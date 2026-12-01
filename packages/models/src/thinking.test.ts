import { describe, expect, it } from "vitest";
import { addressRoot, catalogModels, lookupModel } from "./catalog";
import { callSettings } from "./model";
import { choiceLabel, closestChoice, isChatModel, ownModelKey, parseOwnModelKey, thinkingChoices } from "./providers";

const effort = (...efforts: string[]) => ({ reasons: true, toggle: false, efforts });
const toggle = { reasons: true, toggle: true, efforts: [] };

describe("thinkingChoices", () => {
	it("keeps Prefill's four levels for named providers the catalog does not know, and none for an own address", () => {
		expect(thinkingChoices("anthropic", null)).toEqual(["off", "low", "high", "max"]);
		expect(thinkingChoices("openai-compatible", null)).toEqual([]);
	});

	it("offers the model's own values, weakest first", () => {
		expect(thinkingChoices("openai", effort("xhigh", "low", "none", "medium", "high"))).toEqual([
			"none",
			"low",
			"medium",
			"high",
			"xhigh",
		]);
		expect(thinkingChoices("google", effort("minimal", "low", "medium", "high"))).toEqual(["minimal", "low", "medium", "high"]);
		expect(thinkingChoices("openai-compatible", effort("low", "medium", "xhigh"))).toEqual(["low", "medium", "xhigh"]);
	});

	it("adds the switch where a named provider can send it", () => {
		expect(thinkingChoices("deepseek", toggle)).toEqual(["off", "on"]);
		expect(thinkingChoices("deepseek", { reasons: true, toggle: true, efforts: ["low", "high", "max"] })).toEqual([
			"off",
			"low",
			"high",
			"max",
		]);
		// An own address has no standard switch, only "reasoning_effort".
		expect(thinkingChoices("openai-compatible", toggle)).toEqual([]);
		expect(thinkingChoices("openai-compatible", { reasons: true, toggle: true, efforts: ["low", "high"] })).toEqual([
			"low",
			"high",
		]);
	});

	it("hides the picker for models that do not think, or offer a single choice", () => {
		expect(thinkingChoices("anthropic", { reasons: false, toggle: false, efforts: [] })).toEqual([]);
		expect(thinkingChoices("openai", effort("max"))).toEqual([]);
	});
});

describe("closestChoice and choiceLabel", () => {
	it("moves to the nearest offered value, going up on a tie", () => {
		expect(closestChoice("medium", ["low", "medium", "high"])).toBe("medium");
		expect(closestChoice("high", ["low", "medium", "xhigh"])).toBe("medium");
		expect(closestChoice("off", ["low", "high", "max"])).toBe("low");
		expect(closestChoice("max", ["none", "high"])).toBe("high");
		expect(closestChoice("high", [])).toBeNull();
	});

	it("shows each value by its own name", () => {
		expect(["none", "xhigh", "medium", "on"].map(choiceLabel)).toEqual(["None", "Extra high", "Medium", "On"]);
	});
});

describe("callSettings with catalog thinking", () => {
	it("sends reasoning_effort to an own address as the model names it", () => {
		expect(callSettings("openai-compatible", "medium", null, effort("low", "medium", "xhigh"))).toEqual({
			providerOptions: { openaiCompatible: { reasoningEffort: "medium" } },
		});
		expect(callSettings("openai-compatible", "max", null, effort("low", "medium", "xhigh"))).toEqual({
			providerOptions: { openaiCompatible: { reasoningEffort: "xhigh" } },
		});
		expect(callSettings("openai-compatible", "high", null, toggle)).toEqual({});
		expect(callSettings("openai-compatible", "high", null, null)).toEqual({});
	});

	it("sends a named provider the model's own value, and nothing when it does not think", () => {
		expect(callSettings("anthropic", "medium", null, effort("low", "medium", "high", "max")).reasoning).toBe("medium");
		expect(callSettings("openai", "off", null, effort("none", "low", "high")).reasoning).toBe("none");
		expect(callSettings("google", "high", null, { reasons: false, toggle: false, efforts: [] })).toEqual({});
		expect(callSettings("deepseek", "on", null, toggle)).toEqual({
			providerOptions: { deepseek: { thinking: { type: "enabled" } } },
		});
		expect(callSettings("deepseek", "off", null, toggle)).toEqual({
			providerOptions: { deepseek: { thinking: { type: "disabled" } } },
		});
		// Unknown to the catalog: Prefill's four levels, sent as before.
		expect(callSettings("openai", "max", null, null)).toEqual({ reasoning: "xhigh", providerOptions: { openai: { store: false } } });
	});
});

describe("catalog thinking and own addresses", () => {
	const ADDRESS = "https://zen.example/inference/openai/v1";
	const fetcher = (async () =>
		new Response(
			JSON.stringify({
				zen: {
					api: ADDRESS,
					models: {
						"glm-9": { tool_call: true, reasoning: true, reasoning_options: [{ type: "toggle" }], limit: { context: 200_000 } },
						"kimi-9": {
							tool_call: true,
							reasoning: true,
							reasoning_options: [{ type: "effort", values: ["low", "high", "max"] }, { type: "something-new" }],
						},
						"coder-1": { tool_call: false, reasoning: false, reasoning_options: null },
						// Served at another address, so not a model of this one.
						"claude-9": { tool_call: true, reasoning: true, provider: { api: "https://zen.example/inference/anthropic/v1" } },
					},
				},
			}),
		)) as typeof fetch;

	it("reads thinking support", async () => {
		expect((await lookupModel("openai-compatible", "glm-9", fetcher, ADDRESS)).thinking).toEqual({
			reasons: true,
			toggle: true,
			efforts: [],
		});
		expect((await lookupModel("openai-compatible", "kimi-9", fetcher, `${ADDRESS}/`)).thinking).toEqual({
			reasons: true,
			toggle: false,
			efforts: ["low", "high", "max"],
		});
		expect((await lookupModel("openai-compatible", "coder-1", fetcher, ADDRESS)).thinking).toEqual({
			reasons: false,
			toggle: false,
			efforts: [],
		});
	});

	it("knows an own address only when the catalog lists a provider there", async () => {
		expect((await lookupModel("openai-compatible", "glm-9", fetcher, ADDRESS)).contextTokens).toBe(200_000);
		expect((await lookupModel("openai-compatible", "glm-9", fetcher, "https://other.example/v1")).thinking).toBeNull();
		// Another API style of the same service (same host and base path) counts as the same place.
		expect((await lookupModel("openai-compatible", "claude-9", fetcher, ADDRESS)).thinking).toEqual({
			reasons: true,
			toggle: false,
			efforts: [],
		});
		// The address a user types may leave out the API name: "/inference/v1" for "/inference/openai/v1".
		expect((await lookupModel("openai-compatible", "glm-9", fetcher, "https://zen.example/inference/v1")).contextTokens).toBe(
			200_000,
		);
		// A different service on the same host is not the same place.
		expect((await lookupModel("openai-compatible", "glm-9", fetcher, "https://zen.example/inference/go/v1")).thinking).toBeNull();
		expect((await lookupModel("openai-compatible", "__proto__", fetcher, ADDRESS)).thinking).toBeNull();
	});

	it("keeps only chat models, tool-calling ones first, with what the catalog knows", async () => {
		const models = await catalogModels(
			"openai-compatible",
			["zz-unknown", "coder-1", "kimi-9", "glm-9", "text-embedding-3-small"],
			fetcher,
			ADDRESS,
		);
		expect(models.map((model) => [model.id, model.tools])).toEqual([
			["glm-9", true],
			["kimi-9", true],
			["zz-unknown", null],
		]);
		expect(models[0]).toMatchObject({ contextTokens: 200_000, thinking: { reasons: true, toggle: true, efforts: [] } });
		expect(models[2]).toMatchObject({ thinking: null, price: null });
	});
});

describe("own model keys and chat models", () => {
	const CONNECTION = "c5bcddfd-e0b9-4309-9888-ad6b14be2ab8";

	it("names a model by its connection and its id at the provider", () => {
		const key = ownModelKey(CONNECTION, "accounts/fw/models:glm-5");
		expect(parseOwnModelKey(key)).toEqual({ connectionId: CONNECTION, modelId: "accounts/fw/models:glm-5" });
		// The format before connections, and anything malformed, is not a model.
		expect(parseOwnModelKey(`own:${CONNECTION}`)).toBeNull();
		expect(parseOwnModelKey(`own:not-a-uuid:glm`)).toBeNull();
		expect(parseOwnModelKey(`own:${CONNECTION}:has space`)).toBeNull();
	});

	it("leaves out models that cannot run an agent", () => {
		expect(isChatModel({ id: "glm-5.3", tools: null })).toBe(true);
		expect(isChatModel({ id: "glm-5.3", tools: false })).toBe(false);
		for (const id of ["text-embedding-3-small", "qwen3-embedding-8b", "gpt-image-2", "whisper-1", "jev-decision", "gpt-live-1"]) {
			expect(isChatModel({ id, tools: null })).toBe(false);
		}
	});
});

describe("addressRoot", () => {
	it("drops the version and API-style ending, and keeps services apart", () => {
		expect(addressRoot("https://opencode.ai/inference/go/v1")).toBe("opencode.ai/inference/go");
		expect(addressRoot("https://opencode.ai/inference/go/openai/v1/")).toBe("opencode.ai/inference/go");
		expect(addressRoot("https://opencode.ai/inference/go/google/v1beta")).toBe("opencode.ai/inference/go");
		expect(addressRoot("https://opencode.ai/inference/openai/v1")).toBe("opencode.ai/inference");
		expect(addressRoot("https://openrouter.ai/api/v1")).toBe("openrouter.ai/api");
		expect(addressRoot("not an address")).toBeNull();
	});
});
