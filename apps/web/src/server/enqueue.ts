import "server-only";
import { addJob, mergeJobKey, RUN_JOB_ATTEMPTS, runJobKey } from "@nullfuse/db";
import { db } from "@/server/db";

// Starting the run must never fail the user's message: it is already saved and
// queued, so if this fails the run stays queued and the worker's sweep adds it again.
export async function enqueueRun(input: { runId: string; chatId: string }) {
	try {
		await addJob(db, "run-agent", { runId: input.runId }, { key: runJobKey(input.runId), maxAttempts: RUN_JOB_ATTEMPTS });
	} catch (error) {
		console.error("enqueue run failed", error instanceof Error ? error.message : error);
	}
}

// Watches one merge until it ends. If this fails, the worker's regular merge pass still finishes it.
export async function watchMerge(chatId: string, since: Date) {
	try {
		await addJob(db, "watch-merge", { chatId, since: since.toISOString() }, { key: mergeJobKey(chatId) });
	} catch (error) {
		console.error("watch merge failed", error instanceof Error ? error.message : error);
	}
}
