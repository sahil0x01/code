import { describe, expect, it } from "vitest";
import { listKeyModels } from "./list";

const KEY = "sk-test-0123456789";

function server(status: number, body: unknown) {
	const seen: { url: string; headers: Record<string, string> }[] = [];
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		seen.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
		return new Response(JSON.stringify(body), { status });
	}) as typeof fetch;
	return { fetcher, seen };
}

describe("listKeyModels", () => {
	it("lists an own address's models with the key in a header only", async () => {
		const { fetcher, seen } = server(200, { data: [{ id: "glm-9" }, { id: "kimi-9" }, { id: "glm-9" }] });
		const result = await listKeyModels(
			{ provider: "openai-compatible", apiKey: KEY, baseUrl: "https://zen.example/v1/" },
			{ fetch: fetcher },
		);
		expect(result).toEqual({ ok: true, names: ["glm-9", "kimi-9"] });
		expect(seen[0]?.url).toBe("https://zen.example/v1/models");
		expect(seen[0]?.url).not.toContain(KEY);
		expect(seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
	});

	it("uses each named provider's own list and header", async () => {
		const anthropic = server(200, { data: [{ id: "claude-9" }] });
		await listKeyModels({ provider: "anthropic", apiKey: KEY }, { fetch: anthropic.fetcher });
		expect(anthropic.seen[0]?.headers["x-api-key"]).toBe(KEY);

		const google = server(200, {
			models: [
				{ name: "models/gemini-9", supportedGenerationMethods: ["generateContent"] },
				{ name: "models/embed-9", supportedGenerationMethods: ["embedContent"] },
			],
		});
		expect(await listKeyModels({ provider: "google", apiKey: KEY }, { fetch: google.fetcher })).toEqual({
			ok: true,
			names: ["gemini-9"],
		});
		expect(google.seen[0]?.url).not.toContain(KEY);
		expect(google.seen[0]?.headers["x-goog-api-key"]).toBe(KEY);
	});

	it("explains a refused key, a missing list and an empty one, without the key", async () => {
		const refused = await listKeyModels({ provider: "openai", apiKey: KEY }, { fetch: server(401, {}).fetcher });
		expect(refused).toEqual({ ok: false, message: "The provider did not accept this key." });
		const missing = await listKeyModels({ provider: "deepseek", apiKey: KEY }, { fetch: server(404, {}).fetcher });
		expect(missing.ok).toBe(false);
		const odd = await listKeyModels({ provider: "openai", apiKey: KEY }, { fetch: server(200, { models: 1 }).fetcher });
		expect(odd.ok).toBe(false);
		const empty = await listKeyModels({ provider: "openai", apiKey: KEY }, { fetch: server(200, { data: [] }).fetcher });
		expect(empty).toEqual({ ok: false, message: "The provider listed no models for this key." });
		expect(JSON.stringify([refused, missing, odd, empty])).not.toContain(KEY);
	});

	it("refuses a private address before sending the key", async () => {
		const { seen } = server(200, { data: [] });
		await expect(
			listKeyModels({ provider: "openai-compatible", apiKey: KEY, baseUrl: "http://127.0.0.1:8080/v1" }),
		).rejects.toThrow(/https|private/);
		expect(seen).toHaveLength(0);
	});
});
