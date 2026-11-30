import { z } from "zod";
import { ToolError } from "./errors";

// Parallel's list prices, read 2026-11-30 from docs.parallel.ai/getting-started/pricing: $1 per
// 1,000 searches in "fast" mode with up to 10 results, and $1 per 1,000 pages extracted.
/** Millionths of a dollar. */
export const WEB_SEARCH_COST = 1_000;
export const WEB_FETCH_COST = 1_000;

export const MAX_RESULTS = 10;
const SEARCH_CHARS = 12_000;
const PAGE_CHARS = 30_000;
const TIMEOUT_MS = 30_000;
const BASE_URL = "https://api.parallel.ai/v1";

export type SearchInput = { query: string; objective?: string; domains?: string[] };
export type SearchResult = { url: string; title: string; date: string | null; excerpts: string[] };
export type WebPage = { url: string; title: string; text: string };

/** Where searches and pages come from. Another provider only has to fill this in. */
export type WebClient = {
	search(input: SearchInput, signal?: AbortSignal): Promise<SearchResult[]>;
	read(url: string, signal?: AbortSignal): Promise<WebPage>;
};

const result = z.object({
	url: z.string(),
	title: z.string().nullish(),
	publish_date: z.string().nullish(),
	excerpts: z.array(z.string()).nullish(),
	full_content: z.string().nullish(),
});
const searchResponse = z.object({ results: z.array(result) });
const extractResponse = z.object({
	results: z.array(result),
	errors: z
		.array(z.object({ error_type: z.string().nullish(), http_status_code: z.number().nullish() }))
		.nullish(),
});

export function parallelWeb(options: { apiKey: string; fetch?: typeof fetch }): WebClient {
	const send = options.fetch ?? fetch;

	// The error text from the service is never passed on: it can repeat the request or our key.
	async function post<T>(path: string, body: unknown, shape: z.ZodType<T>, signal?: AbortSignal) {
		const timeout = AbortSignal.timeout(TIMEOUT_MS);
		let response: Response;
		let data: unknown;
		try {
			response = await send(`${BASE_URL}${path}`, {
				method: "POST",
				headers: { "content-type": "application/json", "x-api-key": options.apiKey },
				body: JSON.stringify(body),
				signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
			});
			data = response.ok ? await response.json() : undefined;
		} catch (error) {
			if (signal?.aborted) throw error;
			throw new ToolError("The web service could not be reached. Try again, or carry on without it.");
		}
		if (!response.ok) {
			// A wrong key or an empty balance is ours to fix, so it is logged.
			console.warn(`web service ${path} answered ${response.status}`);
			throw new ToolError(
				response.status === 429
					? "The web service is busy. Wait a moment before trying again."
					: `The web service failed (HTTP ${response.status}). Carry on without it if it fails again.`,
			);
		}
		const parsed = shape.safeParse(data);
		if (!parsed.success) throw new ToolError("The web service sent an answer that could not be read.");
		return parsed.data;
	}

	return {
		async search({ query, objective, domains }, signal) {
			const found = await post(
				"/search",
				{
					mode: "fast",
					search_queries: [query],
					...(objective && { objective }),
					max_chars_total: SEARCH_CHARS,
					advanced_settings: {
						max_results: MAX_RESULTS,
						...(domains?.length && { source_policy: { include_domains: domains } }),
					},
				},
				searchResponse,
				signal,
			);
			return found.results.slice(0, MAX_RESULTS).map((item) => ({
				url: item.url,
				title: item.title ?? "",
				date: item.publish_date ?? null,
				excerpts: item.excerpts ?? [],
			}));
		},
		async read(url, signal) {
			const found = await post(
				"/extract",
				{ urls: [url], advanced_settings: { full_content: { max_chars_per_result: PAGE_CHARS } } },
				extractResponse,
				signal,
			);
			const page = found.results[0];
			const text = (page?.full_content || page?.excerpts?.join("\n\n") || "").slice(0, PAGE_CHARS);
			if (!page || !text) {
				const status = found.errors?.[0]?.http_status_code;
				throw new ToolError(`The page could not be read${status ? ` (HTTP ${status})` : ""}.`);
			}
			return { url: page.url, title: page.title ?? "", text };
		},
	};
}
