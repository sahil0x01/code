import { baseOptions, errorReportingDsn, fromServer, stripPersonalData } from "@/lib/error-reporting";

// Loaded only when reporting is on, and after the page, so it never slows the first paint.
if (errorReportingDsn) {
	void import("@sentry/nextjs").then((Sentry) => {
		Sentry.init({
			...baseOptions,
			beforeSend: (event, hint) => (fromServer(hint.originalException) ? null : stripPersonalData(event)),
		});
	});
}
