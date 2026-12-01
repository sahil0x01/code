import * as Sentry from "@sentry/node";
import { scrubber, secretValuesFromEnv } from "@prefill/secrets/scrub";
import type { Task, TaskList } from "graphile-worker";

let on = false;

/** Starts error reporting to our own Bugsink when SENTRY_DSN is set (docs/error-tracking.md). */
export function startErrorReporting(dsn: string | undefined) {
	if (!dsn) return;
	// The worker's model, sandbox, GitHub and database keys never leave in a report.
	const scrub = scrubber(secretValuesFromEnv(process.env));
	Sentry.init({
		dsn,
		environment: process.env.NODE_ENV ?? "production",
		// Errors only: no tracing or profiling.
		tracesSampleRate: 0,
		// Nothing about people, requests, prompts, queries or local variables: only the error and its stack.
		dataCollection: {
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			httpBodies: [],
			urlQueryParams: false,
			graphQL: { document: false, variables: false },
			genAI: { inputs: false, outputs: false },
			mcp: { inputs: false, outputs: false },
			databaseQueryData: false,
			queues: false,
			stackFrameVariables: false,
		},
		maxBreadcrumbs: 0,
		maxValueLength: 2000,
		beforeSend: (event) => scrub.deep(event),
	});
	on = true;
}

/**
 * Reports an error a job throws, tagged with the job, then throws it again so the queue
 * retries it as before. A run the agent could not finish is not thrown: it is saved on the run.
 */
export function reported(tasks: TaskList, report: (error: unknown, task: string) => void = capture): TaskList {
	return Object.fromEntries(
		Object.entries(tasks).map(([name, task]) => {
			const wrapped: Task = async (payload, helpers) => {
				try {
					return await task?.(payload, helpers);
				} catch (error) {
					report(error, name);
					throw error;
				}
			};
			return [name, wrapped];
		}),
	);
}

function capture(error: unknown, task: string) {
	if (on) Sentry.captureException(error, { tags: { task } });
}

/** Sends what is queued before the process exits. */
export async function flushErrors() {
	if (on) await Sentry.flush(2_000);
}
