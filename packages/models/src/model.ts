import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { JSONValue, LanguageModel } from "ai";
import { closestChoice, type ModelThinking, type ProviderId, thinkingChoices } from "./providers";
import { guardedFetch, type UrlRules } from "./safe-url";

export type ModelConfig = {
	provider: ProviderId;
	modelId: string;
	apiKey: string;
	/** Only for an OpenAI-compatible provider. */
	baseUrl?: string | null;
};

export type ModelOptions = UrlRules & {
	/** Replaces the network, for tests. */
	fetch?: typeof fetch;
	/** An opaque id that stays the same for one conversation (see `openCodeHeaders`). */
	session?: string;
};

/** How Prefill names itself to providers that ask clients to. */
export const CLIENT_NAME = "code-by-prefill/1.0";

/**
 * OpenCode (Zen and Go, under opencode.ai) asks coding agents to name themselves and to send a
 * stable session id per conversation, for routing and prompt caching; Go refuses requests
 * without one. Only sent to OpenCode, so other servers never see the session id.
 */
export function openCodeHeaders(baseUrl: string, session?: string): Record<string, string> | undefined {
	let host: string;
	try {
		host = new URL(baseUrl).hostname.toLowerCase();
	} catch {
		return undefined;
	}
	if (host !== "opencode.ai") return undefined;
	return { "user-agent": CLIENT_NAME, ...(session && { "x-opencode-session": session }) };
}

/**
 * Puts our name first in the user agent. The AI SDK sets its own on every call, which would
 * replace one given as a provider header, so it is added as the request leaves.
 */
function namedFetch(base: typeof fetch): typeof fetch {
	return ((input: string | URL | Request, init?: RequestInit) => {
		const headers = new Headers(init?.headers);
		const current = headers.get("user-agent");
		headers.set("user-agent", current?.startsWith(CLIENT_NAME) ? current : `${CLIENT_NAME} ${current ?? ""}`.trim());
		return base(input, { ...init, headers });
	}) as typeof fetch;
}

export function createUserModel(config: ModelConfig, options: ModelOptions = {}): LanguageModel {
	const { apiKey, modelId } = config;
	// The key is always passed in, so a provider can never pick up ours from the environment.
	if (!apiKey) throw new Error("The API key is empty.");
	const settings = { apiKey, fetch: options.fetch };
	switch (config.provider) {
		case "openai":
			return createOpenAI({ ...settings, baseURL: "https://api.openai.com/v1" })(modelId);
		case "anthropic":
			return createAnthropic({ ...settings, baseURL: "https://api.anthropic.com/v1" })(modelId);
		case "google":
			return createGoogle({
				...settings,
				baseURL: "https://generativelanguage.googleapis.com/v1beta",
			})(modelId);
		case "deepseek":
			return createDeepSeek({ ...settings, baseURL: "https://api.deepseek.com" }).chat(modelId);
		case "openai-compatible":
			if (!config.baseUrl) throw new Error("This model needs an address.");
			return createOpenAICompatible({
				name: "custom",
				apiKey,
				baseURL: config.baseUrl,
				headers: openCodeHeaders(config.baseUrl, options.session),
				fetch: openCodeHeaders(config.baseUrl)
					? namedFetch(options.fetch ?? guardedFetch(options))
					: (options.fetch ?? guardedFetch(options)),
				includeUsage: true,
			}).chatModel(modelId);
	}
}

export type CallSettings = {
	reasoning?: SdkReasoning;
	providerOptions?: Record<string, Record<string, JSONValue>>;
	maxOutputTokens?: number;
};

// Anthropic requires a limit, and the SDK assumes a very low one for names it does not know.
const MAX_ANTHROPIC_OUTPUT = 64_000;

type SdkReasoning = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
const SDK_VALUES: readonly string[] = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

// Prefill's four levels, for models the catalog does not know (as before it was read).
const BASIC = { off: "none", low: "low", high: "high", max: "xhigh" } as const;

/** The AI SDK's value for a chosen thinking value, or undefined to leave it to the provider. */
function sdkValue(value: string, known: boolean): SdkReasoning | undefined {
	if (!known) return BASIC[value as keyof typeof BASIC];
	if (value === "off") return "none";
	return SDK_VALUES.includes(value) ? (value as SdkReasoning) : undefined;
}

/**
 * How the chat's thinking choice, and anything else a provider needs, is sent. `thinking` is
 * what the catalog says the model accepts (see `thinkingChoices`): the choice moves to the
 * nearest one the model offers, is sent as the model names it, and nothing about thinking is
 * sent when it offers none.
 */
export function callSettings(
	provider: ProviderId,
	chosen: string,
	maxOutputTokens?: number | null,
	thinking: ModelThinking | null = null,
): CallSettings {
	const value = closestChoice(chosen, thinkingChoices(provider, thinking));
	const sdk = value === null ? undefined : sdkValue(value, thinking !== null);
	const reasoning = sdk ? { reasoning: sdk } : {};
	switch (provider) {
		case "openai":
			// Nothing is kept on OpenAI's side.
			return { ...reasoning, providerOptions: { openai: { store: false } } };
		case "anthropic":
			// Without this every step pays full price for the whole conversation again.
			return {
				...reasoning,
				providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
				...(maxOutputTokens && { maxOutputTokens: Math.min(maxOutputTokens, MAX_ANTHROPIC_OUTPUT) }),
			};
		case "google":
			return reasoning;
		case "deepseek":
			if (value === null) return {};
			return {
				providerOptions: {
					deepseek:
						value === "off" || value === "none"
							? { thinking: { type: "disabled" } }
							: { thinking: { type: "enabled" }, ...(value !== "on" && { reasoningEffort: value }) },
				},
			};
		// Many servers reject settings they do not know. Only "reasoning_effort" is sent, and only
		// with a value the catalog lists for this model.
		case "openai-compatible":
			return value && thinking ? { providerOptions: { openaiCompatible: { reasoningEffort: value } } } : {};
	}
}
