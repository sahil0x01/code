import { z } from "zod";
import { type ConnectionModel, isChatModel, type ModelPrice, type ModelThinking, type ProviderId } from "./providers";

export type CatalogEntry = {
	contextTokens: number | null;
	maxOutputTokens: number | null;
	price: ModelPrice | null;
	/** Kinds of input the model reads, such as "image" or "pdf". Null when not listed. */
	inputs: string[] | null;
	/** What the model accepts for thinking. Null when the catalog does not say. */
	thinking: ModelThinking | null;
};

const UNKNOWN: CatalogEntry = { contextTokens: null, maxOutputTokens: null, price: null, inputs: null, thinking: null };

const CATALOG_URL = "https://models.dev/api.json";
const KEEP_MS = 60 * 60_000;

const reasoningOption = z.union([
	z.object({ type: z.literal("toggle") }),
	z.object({ type: z.literal("effort"), values: z.array(z.string()) }),
	// Kinds added to the catalog later are ignored rather than dropping the whole model.
	z.object({ type: z.string() }),
]);

const model = z.object({
	tool_call: z.boolean().optional(),
	reasoning: z.boolean().optional(),
	reasoning_options: z.array(reasoningOption).nullish(),
	// Some providers serve a model at its own address, such as an Anthropic-style one.
	provider: z.object({ api: z.string().optional() }).optional(),
	modalities: z.object({ input: z.array(z.string()).optional() }).optional(),
	limit: z.object({ context: z.number().optional(), output: z.number().optional() }).optional(),
	cost: z
		.object({
			input: z.number().nonnegative(),
			output: z.number().nonnegative(),
			cache_read: z.number().nonnegative().optional(),
			cache_write: z.number().nonnegative().optional(),
		})
		.optional(),
});
const provider = z.object({ api: z.string().optional(), models: z.record(z.string(), z.unknown()) });

type Catalog = Record<string, unknown>;
let cached: { at: number; data: Catalog } | undefined;

// A public list; nothing about the user is sent. Without it, models just have no price.
// Only the real network is cached, so tests that pass their own list do not share one.
async function load(fetcher: typeof fetch): Promise<Catalog> {
	const shared = fetcher === fetch;
	if (shared && cached && Date.now() - cached.at < KEEP_MS) return cached.data;
	try {
		const response = await fetcher(CATALOG_URL, { signal: AbortSignal.timeout(5000) });
		if (!response.ok) return (shared && cached?.data) || {};
		const data = z.record(z.string(), z.unknown()).parse(await response.json());
		if (shared) cached = { at: Date.now(), data };
		return data;
	} catch {
		return (shared && cached?.data) || {};
	}
}

const sameAddress = (a: string, b: string) => a.trim().replace(/\/+$/, "").toLowerCase() === b.trim().replace(/\/+$/, "").toLowerCase();

/**
 * An address as host and base path, without the ending a provider adds per API style: a version
 * ("/v1", "/v1beta") and an API name ("/openai", "/anthropic", "/google"). OpenCode Go answers at
 * both ".../inference/go/v1" and ".../inference/go/openai/v1"; both are "opencode.ai/inference/go".
 */
export function addressRoot(raw: string): string | null {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return null;
	}
	const path = url.pathname
		.replace(/\/+$/, "")
		.toLowerCase()
		.replace(/\/v\d+(?:beta\d*|alpha\d*)?$/, "")
		.replace(/\/(?:openai|anthropic|google|gemini)$/, "");
	return `${url.host.toLowerCase()}${path}`;
}

/**
 * The catalog's models for a provider. An own address can serve anything under any name, so its
 * models are known only when the catalog lists a provider there: at that exact address first,
 * then at any address with the same host and base path (another API style of the same service).
 */
function modelsOf(catalog: Catalog, id: ProviderId, baseUrl: string | null = null): Record<string, unknown> {
	if (id !== "openai-compatible") {
		const parsed = provider.safeParse(catalog[id]);
		return parsed.success ? parsed.data.models : {};
	}
	if (!baseUrl) return {};
	const root = addressRoot(baseUrl);
	const exact: Record<string, unknown> = {};
	const near: Record<string, unknown> = {};
	for (const entry of Object.values(catalog)) {
		const parsed = provider.safeParse(entry);
		if (!parsed.success) continue;
		for (const [name, raw] of Object.entries(parsed.data.models)) {
			const api = model.safeParse(raw).data?.provider?.api ?? parsed.data.api;
			// A name like "__proto__" would change these objects rather than add to them.
			if (!api || name === "__proto__") continue;
			if (sameAddress(api, baseUrl)) {
				if (!Object.hasOwn(exact, name)) exact[name] = raw;
			} else if (root && addressRoot(api) === root && !Object.hasOwn(near, name)) {
				near[name] = raw;
			}
		}
	}
	return { ...near, ...exact };
}

/** Thinking support as the catalog lists it, or null when it does not say. */
function thinkingOf(entry: z.infer<typeof model>): ModelThinking | null {
	if (entry.reasoning === undefined) return null;
	const options = entry.reasoning_options ?? [];
	return {
		reasons: entry.reasoning,
		toggle: options.some((option) => option.type === "toggle"),
		efforts: options.flatMap((option) => ("values" in option ? option.values : [])),
	};
}

export async function lookupModel(
	id: ProviderId,
	modelId: string,
	fetcher = fetch,
	baseUrl: string | null = null,
): Promise<CatalogEntry> {
	const models = modelsOf(await load(fetcher), id, baseUrl);
	const found = Object.hasOwn(models, modelId) ? model.safeParse(models[modelId]) : null;
	return found?.success ? describe(found.data) : UNKNOWN;
}

function describe(entry: z.infer<typeof model>): CatalogEntry {
	const { cost, limit, modalities } = entry;
	return {
		thinking: thinkingOf(entry),
		inputs: modalities?.input ?? null,
		contextTokens: limit?.context ?? null,
		maxOutputTokens: limit?.output ?? null,
		price: cost
			? {
					input: cost.input,
					output: cost.output,
					cacheRead: cost.cache_read ?? cost.input,
					cacheWrite: cost.cache_write ?? cost.input,
				}
			: null,
	};
}

/** Model names that can call tools, for the form's suggestions. */
export async function suggestModels(id: ProviderId, fetcher = fetch, baseUrl: string | null = null) {
	return Object.entries(modelsOf(await load(fetcher), id, baseUrl))
		.filter(([, entry]) => model.safeParse(entry).data?.tool_call === true)
		.map(([name]) => name)
		.sort();
}

/**
 * The models a key listed, with what the catalog knows about each, ready to save on a
 * connection. Only models the chat can offer are kept; known tool-callers come first.
 */
export async function catalogModels(
	id: ProviderId,
	names: string[],
	fetcher = fetch,
	baseUrl: string | null = null,
): Promise<ConnectionModel[]> {
	const models = modelsOf(await load(fetcher), id, baseUrl);
	const rank = (tools: boolean | null) => (tools === true ? 0 : 1);
	return names
		.map((name): ConnectionModel => {
			const entry = Object.hasOwn(models, name) ? model.safeParse(models[name]).data : undefined;
			const known = entry ? describe(entry) : UNKNOWN;
			return { id: name, tools: entry?.tool_call ?? null, ...known };
		})
		.filter(isChatModel)
		.sort((a, b) => rank(a.tools) - rank(b.tools) || a.id.localeCompare(b.id));
}

export type OwnUsage = {
	inputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	outputTokens: number;
};

/** An estimate in millionths of a dollar. A dollar price per million tokens is that per token. */
export function priceUsage(price: ModelPrice, usage: OwnUsage) {
	const read = Math.min(usage.cacheReadTokens, usage.inputTokens);
	const write = Math.min(usage.cacheWriteTokens, usage.inputTokens - read);
	return Math.round(
		(usage.inputTokens - read - write) * price.input +
			read * price.cacheRead +
			write * price.cacheWrite +
			usage.outputTokens * price.output,
	);
}
