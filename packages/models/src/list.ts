import { z } from "zod";
import { type ModelConfig, type ModelOptions, openCodeHeaders } from "./model";
import { guardedFetch, UnsafeUrlError } from "./safe-url";

export type KeyModels = { ok: true; names: string[] } | { ok: false; message: string };

const MAX_NAMES = 1000;

// The same shape at OpenAI, Anthropic, DeepSeek and OpenAI-style servers.
const listed = z.object({ data: z.array(z.object({ id: z.string() })) });
const google = z.object({
	models: z.array(z.object({ name: z.string(), supportedGenerationMethods: z.array(z.string()).optional() })),
});

type Source = { url: string; headers: Record<string, string>; read(body: unknown): string[] };

function sourceOf(config: Omit<ModelConfig, "modelId">): Source {
	const { apiKey } = config;
	// The key always goes in a header, never in the address, so it cannot end up in a log line.
	const bearer = { authorization: `Bearer ${apiKey}` };
	const ids = (body: unknown) => listed.parse(body).data.map((entry) => entry.id);
	switch (config.provider) {
		case "openai":
			return { url: "https://api.openai.com/v1/models", headers: bearer, read: ids };
		case "anthropic":
			return {
				url: "https://api.anthropic.com/v1/models?limit=1000",
				headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
				read: ids,
			};
		case "google":
			return {
				url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
				headers: { "x-goog-api-key": apiKey },
				// Only models that write text; the rest are for embeddings and the like.
				read: (body) =>
					google
						.parse(body)
						.models.filter((entry) => entry.supportedGenerationMethods?.includes("generateContent") ?? true)
						.map((entry) => entry.name.replace(/^models\//, "")),
			};
		case "deepseek":
			return { url: "https://api.deepseek.com/models", headers: bearer, read: ids };
		case "openai-compatible":
			if (!config.baseUrl) throw new UnsafeUrlError("Enter the address first.");
			return {
				url: `${config.baseUrl.replace(/\/+$/, "")}/models`,
				headers: { ...openCodeHeaders(config.baseUrl), ...bearer },
				read: ids,
			};
	}
}

/**
 * The model names a key can use, as its provider lists them. One request, and the key is only
 * sent to that provider. An own address is fetched through the same guard as model calls.
 */
export async function listKeyModels(
	config: Omit<ModelConfig, "modelId">,
	options: ModelOptions = {},
): Promise<KeyModels> {
	if (!config.apiKey) return { ok: false, message: "Enter the API key first." };
	const source = sourceOf(config);
	const request =
		options.fetch ?? (config.provider === "openai-compatible" ? guardedFetch(options) : fetch);
	let response: Response;
	try {
		response = await request(source.url, {
			headers: { accept: "application/json", ...source.headers },
			signal: AbortSignal.timeout(10_000),
		});
	} catch (error) {
		if (error instanceof UnsafeUrlError) throw error;
		return { ok: false, message: "Could not reach the provider. Check the address and try again." };
	}
	if (response.status === 401 || response.status === 403) {
		return { ok: false, message: "The provider did not accept this key." };
	}
	if (!response.ok) {
		return { ok: false, message: "This provider did not list its models. Type the model ID instead." };
	}
	try {
		const names = [...new Set(source.read(await response.json()))].filter((name) => /^\S{1,200}$/.test(name));
		if (names.length === 0) return { ok: false, message: "The provider listed no models for this key." };
		return { ok: true, names: names.slice(0, MAX_NAMES) };
	} catch {
		return { ok: false, message: "This provider did not list its models. Type the model ID instead." };
	}
}
