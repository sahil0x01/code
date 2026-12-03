/**
 * How the agent behaves in real runs, from the steps the database keeps. Prints counts and
 * rates only: no request, file name, file content or command is ever shown.
 *
 *   DATABASE_URL=postgres://... pnpm analyse -- --days 14 --by model
 */
import { analyseRun, renderReport, type RunMetrics, type TraceStep } from "@prefill/agent";
import { createDb, run, runStep } from "@prefill/db";
import { and, asc, gte, inArray } from "drizzle-orm";
import { parseArgs } from "node:util";

const { values } = parseArgs({
	options: {
		days: { type: "string", default: "14" },
		status: { type: "string", default: "succeeded,failed,cancelled" },
		model: { type: "string" },
		by: { type: "string", default: "none" },
		"min-steps": { type: "string", default: "3" },
	},
});

const url = process.env.DATABASE_URL;
if (!url) {
	console.error("Set DATABASE_URL.");
	process.exit(2);
}
const db = createDb(url);
const since = new Date(Date.now() - Number(values.days) * 86_400_000);
const statuses = (values.status ?? "").split(",") as ("succeeded" | "failed" | "cancelled")[];

const runs = await db
	.select({ id: run.id, model: run.model, status: run.status })
	.from(run)
	.where(and(gte(run.createdAt, since), inArray(run.status, statuses)));
const wanted = values.model ? runs.filter((row) => row.model === values.model) : runs;
console.log(`${wanted.length} runs since ${since.toISOString().slice(0, 10)}${values.model ? ` on ${values.model}` : ""}`);

// Only what the numbers need. The text of the steps (what the model said and thought) is left out.
const steps = new Map<string, TraceStep[]>();
for (let from = 0; from < wanted.length; from += 100) {
	const ids = wanted.slice(from, from + 100).map((row) => row.id);
	const rows = await db
		.select({
			runId: runStep.runId,
			stepIndex: runStep.stepIndex,
			finishReason: runStep.finishReason,
			toolCalls: runStep.toolCalls,
			toolResults: runStep.toolResults,
			inputTokens: runStep.inputTokens,
			outputTokens: runStep.outputTokens,
			cachedInputTokens: runStep.cachedInputTokens,
			reasoningTokens: runStep.reasoningTokens,
			cost: runStep.cost,
			at: runStep.createdAt,
		})
		.from(runStep)
		.where(inArray(runStep.runId, ids))
		.orderBy(asc(runStep.runId), asc(runStep.stepIndex));
	for (const { runId, ...step } of rows) {
		const list = steps.get(runId) ?? [];
		list.push(step);
		steps.set(runId, list);
	}
}

const groups = new Map<string, RunMetrics[]>();
for (const row of wanted) {
	const list = steps.get(row.id) ?? [];
	if (list.length < Number(values["min-steps"])) continue;
	const key = values.by === "model" ? row.model : values.by === "status" ? row.status : "all runs";
	groups.set(key, [...(groups.get(key) ?? []), analyseRun(list)]);
}
if (groups.size === 0) console.log("No runs with enough steps.");
for (const [key, metrics] of groups) console.log(`\n${renderReport(key, metrics)}`);
await db.$client.end();
