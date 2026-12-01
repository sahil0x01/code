import { addJob, runJobKey } from "@prefill/db";
import { connect } from "@prefill/db/testing";
import type { ExecuteResult } from "@prefill/runner";
import { sql } from "drizzle-orm";
import { runMigrations, runOnce } from "graphile-worker";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDatabase } from "../../../packages/db/test/database-url";
import { CRONTAB, runAgent } from "./tasks";

function scripted(recovered: boolean, result: ExecuteResult) {
	const seen = { executed: 0, retried: 0 };
	return {
		seen,
		deps: {
			recover: async () => recovered,
			execute: async () => {
				seen.executed++;
				return result;
			},
			retryLater: async () => void seen.retried++,
		},
	};
}

describe("runAgent", () => {
	it("starts a run and does not come back", async () => {
		const { seen, deps } = scripted(true, { claimed: true, status: "succeeded", stopReason: "completed" });
		expect(await runAgent(deps, "r")).toEqual({ started: true, status: "succeeded" });
		expect(seen).toEqual({ executed: 1, retried: 0 });
	});

	it.each(["no_capacity", "waiting_turn", "user_busy", "busy", "not_next"] as const)(
		"comes back later when the run has to wait (%s)",
		async (reason) => {
			const { seen, deps } = scripted(true, { claimed: false, reason });
			expect(await runAgent(deps, "r")).toEqual({ started: false, reason });
			expect(seen).toEqual({ executed: 1, retried: 1 });
		},
	);

	it.each(["not_queued", "not_found", "no_credits"] as const)("stops when there is nothing to start (%s)", async (reason) => {
		const { seen, deps } = scripted(true, { claimed: false, reason });
		await runAgent(deps, "r");
		expect(seen).toEqual({ executed: 1, retried: 0 });
	});

	it("leaves a run alone while another attempt is still alive, and checks again later", async () => {
		const { seen, deps } = scripted(false, { claimed: true, status: "succeeded", stopReason: "completed" });
		expect(await runAgent(deps, "r")).toEqual({ started: false, reason: "still_running" });
		expect(seen).toEqual({ executed: 0, retried: 1 });
	});
});

describe("jobs through Graphile Worker", () => {
	const db = connect();
	const connectionString = testDatabase().url;

	beforeAll(async () => {
		await runMigrations({ connectionString });
	});

	afterAll(async () => {
		await db.$client.end();
	});

	it("runs a job the web app added, once per run even when added twice", async () => {
		const runId = crypto.randomUUID();
		await addJob(db, "run-agent", { runId }, { key: runJobKey(runId), maxAttempts: 5 });
		await addJob(db, "run-agent", { runId }, { key: runJobKey(runId), maxAttempts: 5 });

		const seen: unknown[] = [];
		await runOnce({
			connectionString,
			taskList: {
				"run-agent": async (payload) => {
					if ((payload as { runId: string }).runId === runId) seen.push(payload);
				},
			},
		});
		expect(seen).toEqual([{ runId }]);
		// The finished job's row can lag the task on a busy shared database (seen once in CI),
		// so wait briefly. A duplicate job that really stays still fails here.
		await expect
			.poll(
				async () =>
					(await db.execute(sql`select count(*)::int as n from graphile_worker.jobs where key = ${runJobKey(runId)}`))
						.rows[0],
				{ timeout: 2000, interval: 100 },
			)
			.toEqual({ n: 0 });
	});

	it("has a valid schedule", async () => {
		const { parseCrontab } = await import("graphile-worker");
		expect(parseCrontab(CRONTAB).map((item) => item.task)).toEqual([
			"sweep-runs",
			"merge-pulls",
			"cleanup-recordings",
			"refresh-stats",
			"free-credits",
		]);
	});
});
