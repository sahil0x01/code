"use client";

import { useEffect, useState } from "react";

/** `version` is the one this answer is for. */
type Result<T> = { url: string; version: string; data?: T; error?: string };

/**
 * Loads JSON again whenever the address or `version` changes. What is already shown for the
 * same address stays on screen while it reloads, and an old address's answer is never shown.
 */
export function useJson<T>(url: string | null, version: string) {
	const [result, setResult] = useState<Result<T>>();

	useEffect(() => {
		if (url === null) return;
		const abort = new AbortController();
		const fail = (error: string) =>
			setResult((last) => ({ url, version, data: last?.url === url ? last.data : undefined, error }));
		const load = async () => {
			try {
				const response = await fetch(url, { signal: abort.signal, cache: "no-store" });
				const body = (await response.json()) as T | { error: string };
				if (typeof body === "object" && body !== null && "error" in body) fail(body.error as string);
				else setResult({ url, version, data: body as T });
			} catch {
				if (!abort.signal.aborted) fail("Couldn't load this. Check your connection.");
			}
		};
		load();
		return () => abort.abort();
	}, [url, version]);

	// `pending` is true while what is shown is being loaded again.
	return result?.url === url ? { ...result, pending: result.version !== version } : undefined;
}
