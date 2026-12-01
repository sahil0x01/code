import {
	addJob,
	fromCredits,
	MONTHLY_FREE_CREDITS,
	deleteQueuedRecordings,
	expireRecordings,
	type JobPayloads,
	mergeJobKey,
	mergeSinceOf,
	RUN_JOB_ATTEMPTS,
	recoverRun,
	refreshRecentStats,
	runJobKey,
	settleRuns,
	topUpAllFreeCredits,
} from "@prefill/db";
import { type MergeDeps, runMerges } from "@prefill/pulls";
import { type ExecuteResult, executeRun } from "@prefill/runner";
import { destroyStaleAgent37 } from "@prefill/sandbox";
import { createR2Store, r2ConfigFrom } from "@prefill/storage";
import type { Task, TaskList } from "graphile-worker";
import { App } from "octokit";
import { getDeps } from "./deps";
import { loadEnv } from "./env";
import { sweepRuns } from "./sweep";

export const RETRY_SECONDS = 10;
const MERGE_CHECK_SECONDS = 30;
// A merge gives up after two hours, so a watcher never needs longer.
const MERGE_WATCH_MS = 2.5 * 60 * 60_000;
// Longer than a run may last, so a working sandbox is never removed.
const STALE_SANDBOX_MS = 135 * 60_000;

type Reason = Extract<ExecuteResult, { claimed: false }>["reason"];
// These clear up on their own. The others mean there is nothing left to start.
const WAITING: Reason[] = ["busy", "not_next", "user_busy", "waiting_turn", "no_capacity"];

const later = (seconds: number) => new Date(Date.now() + seconds * 1000);

export type RunAgentDeps = {
	/** False while another attempt is still alive on this run. */
	recover(runId: string): Promise<boolean>;
	execute(runId: string): Promise<ExecuteResult>;
	/** Tries the run again in a few seconds. */
	retryLater(runId: string): Promise<void>;
};

/** Starts a run, or comes back later when it has to wait for room. */
export async function runAgent(deps: RunAgentDeps, runId: string) {
	if (!(await deps.recover(runId))) {
		await deps.retryLater(runId);
		return { started: false, reason: "still_running" as const };
	}
	const result = await deps.execute(runId);
	if (!result.claimed && WAITING.includes(result.reason)) await deps.retryLater(runId);
	return result.claimed ? { started: true, status: result.status } : { started: false, reason: result.reason };
}

async function mergeDeps(): Promise<MergeDeps> {
	const env = loadEnv();
	const { db } = await getDeps();
	const app = new App({
		appId: env.GITHUB_APP_ID,
		privateKey: Buffer.from(env.GITHUB_APP_PRIVATE_KEY_BASE64, "base64").toString("utf8"),
	});
	return {
		db,
		github: async (installationId) => (await app.getInstallationOctokit(installationId)).rest,
		enqueue: ({ runId }) => addJob(db, "run-agent", { runId }, { key: runJobKey(runId), maxAttempts: RUN_JOB_ATTEMPTS }),
	};
}

const runAgentTask: Task = async (payload, helpers) => {
	const { runId } = payload as JobPayloads["run-agent"];
	const env = loadEnv();
	const deps = await getDeps();
	const result = await runAgent(
		{
			recover: (id) =>
				recoverRun(deps.db, id, { staleMs: env.RUN_STALE_SECONDS * 1000, maxAttempts: env.RUN_MAX_ATTEMPTS }),
			execute: (id) => executeRun(deps, id),
			retryLater: async (id) => {
				await helpers.addJob("run-agent", { runId: id }, {
					jobKey: runJobKey(id),
					runAt: later(RETRY_SECONDS),
					maxAttempts: RUN_JOB_ATTEMPTS,
				});
			},
		},
		runId,
	);
	helpers.logger.info(`run ${runId}: ${JSON.stringify(result)}`);
};

/** Checks one merge, then comes back in 30 seconds until it ends. */
const watchMergeTask: Task = async (payload, helpers) => {
	const { chatId, since } = payload as JobPayloads["watch-merge"];
	const deps = await mergeDeps();
	const current = await mergeSinceOf(deps.db, chatId);
	// A newer merge request has its own watcher; an ended one needs none.
	if (!current || current.toISOString() !== since) return;
	if (Date.now() - current.getTime() > MERGE_WATCH_MS) return;
	const result = await runMerges(deps, { olderThanMs: (MERGE_CHECK_SECONDS - 5) * 1000, limit: 1, chatId });
	if (result.failed.length > 0) helpers.logger.warn(`merge check failed: ${JSON.stringify(result.failed)}`);
	if (await mergeSinceOf(deps.db, chatId)) {
		await helpers.addJob("watch-merge", payload, { jobKey: mergeJobKey(chatId), runAt: later(MERGE_CHECK_SECONDS) });
	}
};

/** A safety net for merges whose watcher was lost. */
const mergePullsTask: Task = async (_payload, helpers) => {
	const result = await runMerges(await mergeDeps(), { olderThanMs: 30_000, limit: 50 });
	if (result.failed.length > 0) helpers.logger.warn(`some merges could not be checked: ${JSON.stringify(result.failed)}`);
};

/** Runs whose worker died go back to the queue, lost jobs are added again, and missed charges are made. */
const sweepRunsTask: Task = async (_payload, helpers) => {
	const env = loadEnv();
	const { db } = await getDeps();
	const result = await sweepRuns(
		db,
		({ runId }) => addJob(db, "run-agent", { runId }, { key: runJobKey(runId), maxAttempts: RUN_JOB_ATTEMPTS }),
		{ staleMs: env.RUN_STALE_SECONDS * 1000, maxAttempts: env.RUN_MAX_ATTEMPTS, stalledQueuedMs: 2 * 60_000 },
	);
	const settled = await settleRuns(db, "all");
	if (result.swept.length > 0 || result.retriggered > 0 || settled > 0) {
		helpers.logger.warn(`run sweep: ${JSON.stringify({ ...result, settled })}`);
	}
};

/** Deletes leftover Agent37 sandboxes and expired recordings. */
const cleanupTask: Task = async (_payload, helpers) => {
	const env = loadEnv();
	const { db } = await getDeps();
	if (env.SANDBOX_DRIVER === "agent37" && env.AGENT37_API_KEY) {
		try {
			const result = await destroyStaleAgent37({ apiKey: env.AGENT37_API_KEY, olderThanMs: STALE_SANDBOX_MS });
			if (result.removed > 0 || result.failed.length > 0) helpers.logger.warn(`removed leftover sandboxes: ${JSON.stringify(result)}`);
		} catch (error) {
			helpers.logger.error(`could not check for leftover sandboxes: ${error instanceof Error ? error.message : error}`);
		}
	}
	await expireRecordings(db);
	const config = r2ConfigFrom(env);
	// Without storage settings the files stay queued until there are some.
	if (!config) return;
	const result = await deleteQueuedRecordings(db, createR2Store(config).remove);
	if (result.failed.length > 0) helpers.logger.error(`some recordings could not be deleted: ${result.failed.length}`);
};

const refreshStatsTask: Task = async () => {
	const { db } = await getDeps();
	await refreshRecentStats(db);
};

// Daily, not only on the 1st: a top-up is given once a month whatever the time, and a missed tick is caught the next day.
const freeCreditsTask: Task = async (_payload, helpers) => {
	const { db } = await getDeps();
	const given = await topUpAllFreeCredits(db, { target: fromCredits(MONTHLY_FREE_CREDITS) });
	if (given > 0) helpers.logger.info(`monthly free credits: topped up ${given} users`);
};

export const runTasks: TaskList = { "run-agent": runAgentTask };

export const upkeepTasks: TaskList = {
	"watch-merge": watchMergeTask,
	"merge-pulls": mergePullsTask,
	"sweep-runs": sweepRunsTask,
	"cleanup-recordings": cleanupTask,
	"refresh-stats": refreshStatsTask,
	"free-credits": freeCreditsTask,
};

// One attempt each: the next tick tries again. Ticks missed while the worker was down are skipped.
export const CRONTAB = [
	"* * * * * sweep-runs ?max=1",
	"*/5 * * * * merge-pulls ?max=1",
	"*/10 * * * * cleanup-recordings ?max=1",
	"7 * * * * refresh-stats ?max=1",
	"20 0 * * * free-credits ?max=1",
].join("\n");
