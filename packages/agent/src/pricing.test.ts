import { describe, expect, it } from "vitest";
import { modelCost, priceModel } from "./pricing";

const usage = { inputTokens: 1_000_000, cachedInputTokens: 900_000, outputTokens: 100_000 };

describe("modelCost", () => {
	it("prices cached input, new input and output apart", () => {
		// 900k x 0.028 + 100k x 0.138 + 100k x 0.275
		expect(modelCost("deepseek-flash", usage)).toBe(66_500);
		// 900k x 0.33 + 100k x 1.65 + 100k x 3.301
		expect(modelCost("deepseek-v4-pro", usage)).toBe(792_100);
	});
});

describe("priceModel", () => {
	it("prices the model that answered, then the one asked for, then the dearest", () => {
		expect(priceModel("deepseek-v4-flash", "deepseek-v4-pro")).toBe("deepseek-flash");
		expect(priceModel(undefined, "deepseek-flash")).toBe("deepseek-flash");
		expect(priceModel("something-else", "unknown")).toBe("deepseek-v4-pro");
	});
});
