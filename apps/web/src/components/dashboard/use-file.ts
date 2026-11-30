"use client";

import { useEffect, useState } from "react";
import type { createFileCache } from "@/lib/file-cache";
import type { FileResponse } from "@/lib/file-handler";

type Wanted = { key: string; url: string; /** The file, whichever version of it. */ name: string };

type Result = { key: string; name: string; data?: FileResponse; error?: string };

/**
 * The file being read. One already in the cache shows at once. While a newer version
 * loads, the old one stays on screen.
 */
export function useFile(cache: ReturnType<typeof createFileCache>, wanted: Wanted | null, version: string) {
	const [result, setResult] = useState<Result>();
	const { key, url, name } = wanted ?? {};

	useEffect(() => {
		if (!key || !url || !name) return;
		let current = true;
		cache.open({ key, url }).then(
			(data) => current && setResult({ key, name, data }),
			(error: Error) =>
				current &&
				setResult((last) => ({
					key,
					name,
					data: last?.name === name ? last.data : undefined,
					error: error.message,
				})),
		);
		return () => {
			current = false;
		};
	}, [cache, key, url, name, version]);

	if (!wanted) return {};
	const cached = cache.get(wanted.key);
	if (cached) return { data: cached };
	return result?.name === wanted.name ? { data: result.data, error: result.error } : {};
}
