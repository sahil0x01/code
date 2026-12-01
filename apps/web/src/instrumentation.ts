import type { Instrumentation } from "next";
import { errorReportingDsn } from "@/lib/error-reporting";

export async function register() {
	await import("./env");
	if (errorReportingDsn && process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server");
}

/** Errors from server components, route handlers, server actions and the proxy. */
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
	if (!errorReportingDsn || process.env.NEXT_RUNTIME !== "nodejs") return;
	const Sentry = await import("@sentry/nextjs");
	Sentry.captureRequestError(...args);
};
