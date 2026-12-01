// Shared by the server and the browser: what an error report may carry.
// Reports go to our own Bugsink (docs/error-tracking.md), never to a third party.

type Event = {
	request?: { cookies?: unknown; headers?: unknown; data?: unknown; query_string?: unknown; env?: unknown };
	user?: unknown;
	breadcrumbs?: unknown;
};

/** Reporting is on only when a DSN was set when the app was built. */
export const errorReportingDsn = process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;

/**
 * Errors from the server reach the browser with a digest. The server already reported them,
 * with its secrets hidden, so the browser drops them (in development they carry the full message).
 */
export function fromServer(error: unknown) {
	return typeof error === "object" && error !== null && "digest" in error;
}

/** Keeps the page address and the error, and drops what could identify a person or hold their data. */
export function stripPersonalData<T extends Event>(event: T): T {
	if (event.request) {
		delete event.request.cookies;
		delete event.request.headers;
		delete event.request.data;
		delete event.request.query_string;
		delete event.request.env;
	}
	delete event.user;
	// Breadcrumbs can hold earlier requests and console output, which may include user content.
	delete event.breadcrumbs;
	return event;
}

export const baseOptions = {
	dsn: errorReportingDsn,
	environment: process.env.NODE_ENV,
	// Errors only: no tracing, sessions or replays.
	tracesSampleRate: 0,
	// Nothing about people, requests, queries or local variables: only the error and its stack.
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
};
