import * as Sentry from "@sentry/nextjs";
import { scrubber, secretValuesFromEnv } from "@prefill/secrets/scrub";
import { baseOptions, errorReportingDsn, stripPersonalData } from "@/lib/error-reporting";

if (errorReportingDsn) {
	// The app's own keys (GitHub, database, auth) never leave in a report.
	const scrub = scrubber(secretValuesFromEnv(process.env));
	Sentry.init({
		...baseOptions,
		beforeSend: (event) => scrub.deep(stripPersonalData(event)),
	});
}
