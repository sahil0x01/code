"use client";

import { useEffect } from "react";
import "./globals.css";
import { errorReportingDsn, fromServer } from "@/lib/error-reporting";

/** Shown when even the root layout fails. It replaces the whole page, so it brings its own html. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
	useEffect(() => {
		if (!errorReportingDsn || fromServer(error)) return;
		void import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error));
	}, [error]);

	return (
		<html lang="en">
			<body className="flex min-h-dvh items-center justify-center bg-background p-6 font-sans text-foreground">
				<main className="pixel flex max-w-md flex-col gap-4 bg-surface p-6">
					<h1 className="text-xl font-semibold">Something went wrong</h1>
					<p className="text-sm leading-relaxed text-muted">
						The page could not load. Try again. If it keeps happening, we have the error and will look at it.
					</p>
					{error.digest && <p className="font-mono text-xs text-subtle">Reference: {error.digest}</p>}
					<button
						type="button"
						onClick={reset}
						className="pixel pressable h-10.5 w-fit bg-accent px-5 text-sm font-medium text-accent-foreground"
					>
						Try again
					</button>
				</main>
			</body>
		</html>
	);
}
