// No imports, so browser code can use this file.
export const PROVIDERS = [
	{ id: "openai", label: "OpenAI" },
	{ id: "anthropic", label: "Anthropic" },
	{ id: "google", label: "Google" },
	{ id: "deepseek", label: "DeepSeek" },
	{ id: "openai-compatible", label: "OpenAI-compatible (own address)" },
] as const;

export type ProviderId = (typeof PROVIDERS)[number]["id"];

export function isProviderId(value: unknown): value is ProviderId {
	return PROVIDERS.some((provider) => provider.id === value);
}

/** Prefill's own four levels, for its models and for named-provider models the catalog does not know. */
export const BASIC_LEVELS = ["off", "low", "high", "max"] as const;

/**
 * Every thinking value the app knows, weakest first. "off" and "on" are a model's switch;
 * the rest are effort values as providers name them. Used to find the nearest one.
 */
const STRENGTH = ["off", "none", "minimal", "low", "medium", "high", "on", "xhigh", "max"] as const;

/**
 * What a model accepts for thinking, from the public models.dev catalog: whether it reasons,
 * whether it takes an on/off switch, and the effort values it takes (such as "low", "xhigh").
 */
export type ModelThinking = { reasons: boolean; toggle: boolean; efforts: string[] };

const rank = (value: string) => {
	const at = STRENGTH.indexOf(value as (typeof STRENGTH)[number]);
	return at === -1 ? STRENGTH.indexOf("medium") : at;
};

/**
 * The thinking values the chat offers for a model: its own, as the catalog lists them, weakest
 * first. Empty hides the picker and sends nothing. Without catalog data (null), a named provider
 * keeps Prefill's four levels; an own address gets none, as its servers may reject settings
 * they do not know. An own address has no standard switch, only "reasoning_effort".
 */
export function thinkingChoices(provider: ProviderId, thinking: ModelThinking | null): string[] {
	if (!thinking) return provider === "openai-compatible" ? [] : [...BASIC_LEVELS];
	if (!thinking.reasons) return [];
	const canSwitch = thinking.toggle && provider !== "openai-compatible";
	const efforts = [...new Set(thinking.efforts)].filter((value) => /^[a-z]{1,20}$/.test(value));
	const values = efforts.length > 0 ? efforts : canSwitch ? ["on"] : [];
	// A switch adds "off", unless the model already has an effort that turns thinking off.
	const all = canSwitch && !values.includes("none") ? ["off", ...values] : values;
	const sorted = all.sort((a, b) => rank(a) - rank(b));
	return sorted.length > 1 ? sorted : [];
}

/** The offered value nearest in strength to the chosen one (ties go up), or null when none is offered. */
export function closestChoice(chosen: string, offered: readonly string[]): string | null {
	if (offered.includes(chosen)) return chosen;
	const at = rank(chosen);
	let best: string | null = null;
	for (const option of offered) {
		const distance = Math.abs(rank(option) - at);
		const bestDistance = best === null ? Infinity : Math.abs(rank(best) - at);
		if (distance < bestDistance || (distance === bestDistance && rank(option) > at)) best = option;
	}
	return best;
}

/** How a thinking value is shown: its own name, nothing added. */
export const choiceLabel = (value: string) =>
	value === "xhigh" ? "Extra high" : value.charAt(0).toUpperCase() + value.slice(1);

/** Below this, long chats are likely to outgrow the model. */
export const SMALL_CONTEXT_TOKENS = 128_000;

/** Dollars per million tokens. */
export type ModelPrice = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * One model a saved connection (provider, address, key) can use, as its provider listed it,
 * with what the public catalog knows about it. Null fields: the catalog does not say.
 */
export type ConnectionModel = {
	id: string;
	tools: boolean | null;
	thinking: ModelThinking | null;
	contextTokens: number | null;
	maxOutputTokens: number | null;
	price: ModelPrice | null;
	inputs: string[] | null;
};

/** A model the catalog lists at no charge. A price it does not list is unknown, not free. */
export const isFreeModel = (model: Pick<ConnectionModel, "price">) =>
	model.price !== null && model.price.input === 0 && model.price.output === 0;

// Listed by providers next to chat models, but they cannot run an agent.
const NOT_CHAT = /embed|rerank|transcri|whisper|tts|speech|voice|moderation|decision|image|video|audio|realtime|live/i;

/** Whether a listed model can be offered in the chat: not known to lack tool calling, and not a non-chat kind. */
export const isChatModel = (model: Pick<ConnectionModel, "id" | "tools">) =>
	model.tools !== false && !NOT_CHAT.test(model.id);

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const OWN = new RegExp(`^own:(${UUID}):(\\S{1,200})$`);

/**
 * How a user's own model is named on a run: the connection and the model's id at that provider.
 * Any "own:" name must never use our key.
 */
export const ownModelKey = (connectionId: string, modelId: string) => `own:${connectionId}:${modelId}`;
export const isOwnModelKey = (model: string) => model.startsWith("own:");
export function parseOwnModelKey(model: string): { connectionId: string; modelId: string } | null {
	const found = OWN.exec(model);
	return found?.[1] && found[2] ? { connectionId: found[1], modelId: found[2] } : null;
}
