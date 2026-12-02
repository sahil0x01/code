import type { ActivityStep } from "@prefill/db";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
import { RunActivity } from "./run-activity";

const step = (stepIndex: number, name: string, label: string, reasoning = "hmm"): ActivityStep =>
	({
		stepIndex,
		reasoning,
		reasoningTokens: 12,
		text: "",
		calls: [{ id: `c${stepIndex}`, name, label }],
		results: [{ id: `c${stepIndex}`, isError: false, preview: "ok" }],
	}) as unknown as ActivityStep;

describe("RunActivity", () => {
	it("folds many thoughts and calls into one line", () => {
		const steps = [
			...Array.from({ length: 20 }, (_, index) => step(index, "bash", `echo ${index}`)),
			step(20, "read", "a.ts"),
		];
		const html = renderToStaticMarkup(
			createElement(RunActivity, { chatId: "c", runId: "r", active: false, running: false, steps, summary: null }),
		);
		expect(html.match(/Read 1 file, ran 20 commands/g)).toHaveLength(1);
		expect(html).toContain("21 thoughts");
		expect(html.match(/<details/g)?.length ?? 0).toBeLessThan(50);
	});
});
