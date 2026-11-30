import { sql } from "drizzle-orm";
import type { Db } from "./index";

/** Jobs the worker runs, with what each one is given. */
export type JobPayloads = {
	"run-agent": { runId: string };
	"watch-merge": { chatId: string; since: string };
};

export type JobName = keyof JobPayloads;

export type JobOptions = {
	/** One waiting job per key: adding another replaces it, so a run is never queued twice. */
	key: string;
	runAt?: Date;
	maxAttempts?: number;
};

export const runJobKey = (runId: string) => `run:${runId}`;
export const mergeJobKey = (chatId: string) => `merge:${chatId}`;

/**
 * Adds a job for the worker (Graphile Worker). The worker creates the `graphile_worker` schema when
 * it starts, so until then this throws; callers leave the run queued and the sweep adds it again.
 */
export async function addJob<Name extends JobName>(db: Db, name: Name, payload: JobPayloads[Name], options: JobOptions) {
	await db.execute(sql`select graphile_worker.add_job(
		identifier => ${name},
		payload => ${JSON.stringify(payload)}::json,
		run_at => ${options.runAt?.toISOString() ?? null}::timestamptz,
		max_attempts => ${options.maxAttempts ?? null}::int,
		job_key => ${options.key}
	)`);
}

// For failures before a run is claimed, such as the database being away.
export const RUN_JOB_ATTEMPTS = 5;
