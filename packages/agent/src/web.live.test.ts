import { describe, expect, it } from "vitest";
import { webTools } from "./tools/web";
import { parallelWeb } from "./web";
import { webSources } from "./web-format";

// Calls the real service and costs a fraction of a cent, so it is opt-in:
//   PARALLEL_API_KEY=... pnpm --filter @nullfuse/agent test
const apiKey = process.env.PARALLEL_API_KEY;

describe.skipIf(!apiKey)("web tools with the real service", () => {
	// Every answer is kept, to check what was billed and whether the request drew warnings.
	const answers: { path: string; status: number; usage: unknown; warnings: unknown }[] = [];
	const watched: typeof fetch = async (input, init) => {
		const response = await fetch(input, init);
		const body = (await response.clone().json().catch(() => ({}))) as { usage?: unknown; warnings?: unknown };
		answers.push({
			path: new URL(String(input)).pathname,
			status: response.status,
			usage: body.usage,
			warnings: body.warnings,
		});
		return response;
	};
	const log: string[] = [];
	const tools = webTools({
		client: parallelWeb({ apiKey: apiKey ?? "", fetch: watched }),
		clean: (text) => text,
		charge: async (cost) => {
			log.push(`charge ${cost}`);
			return true;
		},
		refund: async (cost) => {
			log.push(`refund ${cost}`);
		},
	});
	const context = { toolCallId: "1", messages: [], context: {} };
	const search = (input: { query: string; objective?: string; domains?: string[] }) =>
		tools.web_search.execute!(input, context) as Promise<string>;
	const read = (url: string) => tools.fetch_url.execute!({ url }, context) as Promise<string>;

	it("searches", async () => {
		const started = Date.now();
		const output = await search({ query: "Node.js 24 release notes", objective: "Find what is new in Node.js 24." });
		const sources = webSources(output);
		console.log("search", Date.now() - started, "ms,", output.length, "characters", sources, answers.at(-1));
		expect(sources.length).toBeGreaterThan(0);
		expect(answers.at(-1)).toMatchObject({ status: 200 });
		expect(answers.at(-1)?.warnings ?? []).toEqual([]);
	}, 60_000);

	it("keeps to the domains asked for", async () => {
		const sources = webSources(await search({ query: "fs.glob documentation", domains: ["nodejs.org"] }));
		console.log("domains", sources.map((source) => source.url));
		expect(sources.length).toBeGreaterThan(0);
		for (const source of sources) expect(new URL(source.url).hostname).toMatch(/(^|\.)nodejs\.org$/);
		expect(answers.at(-1)?.warnings ?? []).toEqual([]);
	}, 60_000);

	it("reads a page", async () => {
		const started = Date.now();
		const output = await read("https://nodejs.org/en/about");
		console.log("read", Date.now() - started, "ms,", output.length, "characters", answers.at(-1));
		console.log(output.slice(0, 700));
		expect(webSources(output)[0]?.url).toContain("nodejs.org");
		expect(output.length).toBeGreaterThan(500);
		// One warning is expected: it is about ranking excerpts, and the whole page is used instead.
		for (const warning of (answers.at(-1)?.warnings ?? []) as { message: string }[]) {
			expect(warning.message).toContain("Neither objective nor search_queries");
		}
	}, 60_000);

	it("reports a page that cannot be read, and gives the price back", async () => {
		const before = log.length;
		const result = await read("https://nodejs.org/this-page-does-not-exist-8f3a1").catch((error: Error) => error);
		console.log("missing page:", result instanceof Error ? result.message : result.slice(0, 700), answers.at(-1));
		// Some sites answer a missing page with a readable one, which is a success.
		expect(log.slice(before)).toEqual(result instanceof Error ? ["charge 1000", "refund 1000"] : ["charge 1000"]);
	}, 60_000);
});
