import { generateText } from "ai";
import { describe, expect, it } from "vitest";
import {
	createPlatformModel,
	PLATFORM_MODEL_IDS,
	REASONING_LEVELS,
	type ReasoningLevel,
	reasoningOptions,
	toVeniceBody,
} from "./model";

// Captures what would be sent to Venice, without calling it.
async function send(modelId: (typeof PLATFORM_MODEL_IDS)[number], level: ReasoningLevel) {
	let body: Record<string, unknown> = {};
	let url = "";
	const model = createPlatformModel(modelId, {
		apiKey: "test",
		fetch: (async (to: string, init: { body: string }) => {
			url = String(to);
			body = JSON.parse(init.body);
			return new Response(
				JSON.stringify({
					id: "1",
					created: 0,
					model: modelId,
					choices: [
						{
							index: 0,
							finish_reason: "stop",
							message: { role: "assistant", content: "ok", reasoning_content: "because" },
						},
					],
					usage: {
						prompt_tokens: 10,
						completion_tokens: 5,
						total_tokens: 15,
						prompt_tokens_details: { cached_tokens: 4 },
						completion_tokens_details: { reasoning_tokens: 3 },
					},
				}),
				{ headers: { "content-type": "application/json" } },
			);
		}) as unknown as typeof fetch,
	});
	const result = await generateText({ model, prompt: "hi", providerOptions: reasoningOptions(level) });
	return { body, result, url };
}

describe.each(PLATFORM_MODEL_IDS)("reasoning on %s", (modelId) => {
	it.each(REASONING_LEVELS)("sends the %s setting the way Venice takes it", async (level) => {
		const { body, url } = await send(modelId, level);
		expect(url).toBe("https://api.venice.ai/api/v1/chat/completions");
		expect(body.thinking).toBeUndefined();
		expect(body.venice_parameters).toEqual({ include_venice_system_prompt: false, enable_web_search: "off" });
		const expected = level === "off" ? "none" : level === "max" && modelId === "deepseek-v4-pro" ? "high" : level;
		expect(body.reasoning_effort).toBe(expected);
	});

	it("reports the thinking and the token breakdown", async () => {
		const { result } = await send(modelId, "high");
		expect(result.reasoningText).toBe("because");
		expect(result.usage.inputTokenDetails.cacheReadTokens).toBe(4);
		expect(result.usage.outputTokenDetails.reasoningTokens).toBe(3);
	});
});

describe("toVeniceBody", () => {
	it("leaves the effort out when none was asked for", () => {
		expect(toVeniceBody({ model: "m" }, ["none", "high"])).toEqual({
			model: "m",
			venice_parameters: { include_venice_system_prompt: false, enable_web_search: "off" },
		});
	});

	it("steps down to an effort the model takes", () => {
		expect(toVeniceBody({ reasoning_effort: "max" }, ["none", "low", "medium", "high"]).reasoning_effort).toBe("high");
		expect(toVeniceBody({ reasoning_effort: "medium" }, ["none", "low", "high"]).reasoning_effort).toBe("low");
	});
});
