import { createDeepSeek } from "@ai-sdk/deepseek";
import type { JSONValue } from "ai";

/** The models we pay for, by the names runs store. Venice serves them. */
export const PLATFORM_MODEL_IDS = ["deepseek-v4-pro", "deepseek-flash"] as const;
export type PlatformModelId = (typeof PLATFORM_MODEL_IDS)[number];

export const VENICE_BASE_URL = "https://api.venice.ai/api/v1";

const VENICE: Record<PlatformModelId, { id: string; efforts: string[] }> = {
	"deepseek-v4-pro": { id: "deepseek-v4-pro", efforts: ["none", "low", "medium", "high"] },
	"deepseek-flash": { id: "deepseek-v4-flash", efforts: ["none", "low", "high", "max"] },
};

const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

/** The strongest effort the model takes that is not above the one asked for. */
function fitEffort(asked: string, allowed: string[]) {
	const at = EFFORT_ORDER.indexOf(asked);
	for (let i = at; i >= 0; i--) {
		const effort = EFFORT_ORDER[i];
		if (effort && allowed.includes(effort)) return effort;
	}
	return allowed[0];
}

/** Rewrites DeepSeek's request into what Venice accepts. */
export function toVeniceBody(body: Record<string, unknown>, efforts: string[]) {
	const { thinking, reasoning_effort: asked, ...rest } = body as {
		thinking?: { type?: string };
		reasoning_effort?: string;
	} & Record<string, unknown>;
	const effort = thinking?.type === "disabled" ? "none" : asked;
	return {
		...rest,
		...(effort !== undefined && { reasoning_effort: fitEffort(effort, efforts) }),
		venice_parameters: { include_venice_system_prompt: false, enable_web_search: "off" },
	};
}

function veniceFetch(efforts: string[], base: typeof fetch = fetch): typeof fetch {
	return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
		if (typeof init?.body !== "string") return base(input, init);
		const body = toVeniceBody(JSON.parse(init.body) as Record<string, unknown>, efforts);
		return base(input, { ...init, body: JSON.stringify(body) });
	}) as typeof fetch;
}

export function createPlatformModel(modelId: PlatformModelId, options: { apiKey?: string; fetch?: typeof fetch } = {}) {
	const apiKey = options.apiKey ?? process.env.VENICE_API_KEY;
	if (!apiKey) throw new Error("VENICE_API_KEY is not set");
	const { id, efforts } = VENICE[modelId];
	return createDeepSeek({ apiKey, baseURL: VENICE_BASE_URL, fetch: veniceFetch(efforts, options.fetch) }).chat(id);
}

export const REASONING_LEVELS = ["off", "low", "high", "max"] as const;
export type ReasoningLevel = (typeof REASONING_LEVELS)[number];

/** How hard the model thinks before answering, as DeepSeek's own settings. */
export function reasoningOptions(level: ReasoningLevel): Record<string, Record<string, JSONValue>> {
	return {
		deepseek:
			level === "off"
				? { thinking: { type: "disabled" } }
				: { thinking: { type: "enabled" }, reasoningEffort: level },
	};
}
