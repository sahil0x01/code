import type { PlatformModelId } from "./model";

// Venice's list prices in US dollars per million tokens, read 2026-11-30 from docs.venice.ai/models/text.
const PRICES: Record<PlatformModelId, { cached: number; input: number; output: number }> = {
	"deepseek-v4-pro": { cached: 0.33, input: 1.65, output: 3.301 },
	"deepseek-flash": { cached: 0.028, input: 0.138, output: 0.275 },
};

export type TokenUsage = { inputTokens: number; cachedInputTokens: number; outputTokens: number };

/** An estimate in millionths of a dollar. A dollar price per million tokens is that per token. */
export function modelCost(model: PlatformModelId, usage: TokenUsage) {
	const price = PRICES[model];
	const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
	return Math.round(
		cached * price.cached + (usage.inputTokens - cached) * price.input + usage.outputTokens * price.output,
	);
}

/** The model that answered, which differs from the one asked for after a fallback. */
export function priceModel(answered: string | undefined, asked: string): PlatformModelId {
	for (const name of [answered, asked]) {
		if (name?.includes("flash")) return "deepseek-flash";
		if (name?.includes("pro")) return "deepseek-v4-pro";
	}
	// An unknown model is priced as the dearest, so the spending cap still holds.
	return "deepseek-v4-pro";
}
