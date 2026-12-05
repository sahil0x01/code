import type { Sandbox } from "@prefill/sandbox";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { runAgent } from "./agent";
import {
	type AskUserQuestion,
	askUserInputSchema,
	formatAnswers,
} from "./tools/ask-user";
import { answer, toolCalls } from "./testing";

const ok = { stdout: "", stderr: "", exitCode: 0, timedOut: false, truncated: false };
const sandbox: Sandbox = {
	id: "fake",
	workdir: "/w",
	exec: async () => ok,
	readFile: async () => new Uint8Array(),
	writeFile: async () => {},
	destroy: async () => {},
};

const questions: AskUserQuestion[] = [
	{
		header: "Auth",
		question: "Which session should the page use?",
		options: [
			{ label: "Existing session", description: "Reuse the cookie.", recommended: true },
			{ label: "API token", description: "Add a token." },
		],
	},
];

const ask = toolCalls({ name: "ask_user", input: { questions } });

describe("ask_user", () => {
	it("turns choices, descriptions and custom text into a readable result", () => {
		const text = formatAnswers(questions, [
			{
				header: "Auth",
				selected: ["Existing session"],
				custom: "Keep the current cookie name.",
				skipped: false,
			},
		]);
		expect(text).toContain("<answers>");
		expect(text).toContain('"Existing session" (Reuse the cookie.)');
		expect(text).toContain('Their own answer: "Keep the current cookie name."');
	});

	it("says when a question was skipped", () => {
		const text = formatAnswers(questions, [
			{ header: "Auth", selected: [], custom: null, skipped: true },
		]);
		expect(text).toContain("skipped");
		expect(text).toContain("use your judgment");
	});

	it("rejects duplicate labels and more than four questions", () => {
		const duplicate = askUserInputSchema.safeParse({
			questions: [
				{
					header: "A",
					question: "Pick one",
					options: [{ label: "Same" }, { label: "Same" }],
				},
			],
		});
		expect(duplicate.success).toBe(false);

		const tooMany = askUserInputSchema.safeParse({
			questions: Array.from({ length: 5 }, (_, index) => ({
				header: `Q${index}`,
				question: "Pick one",
				options: [{ label: "A" }, { label: "B" }],
			})),
		});
		expect(tooMany.success).toBe(false);
	});

	it("blocks the run, then gives the answer to the model", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [ask, answer("Used the existing session.")] });
		let asked: AskUserQuestion[] | undefined;

		const result = await runAgent({
			model,
			sandbox,
			messages: [{ role: "user", content: "Build the settings page" }],
			checkBeforeFinish: false,
			askUser: async ({ questions: sent }) => {
				asked = sent;
				return [
					{
						header: "Auth",
						selected: ["Existing session"],
						custom: null,
						skipped: false,
					},
				];
			},
		});

		expect(asked?.[0]?.header).toBe("Auth");
		expect(result.stoppedBy).toBe("completed");
		const second = JSON.stringify(model.doGenerateCalls[1]?.prompt);
		expect(second).toContain("<answers>");
		expect(second).toContain("Existing session");
	});

	it("is offered to read-only runs too", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [ask, answer("Planned it.")] });
		let called = false;

		await runAgent({
			model,
			sandbox,
			messages: [{ role: "user", content: "/plan the settings page" }],
			readOnly: true,
			checkBeforeFinish: false,
			askUser: async () => {
				called = true;
				return [{ header: "Auth", selected: [], custom: "Use a token", skipped: false }];
			},
		});

		expect(called).toBe(true);
	});

	it("does not treat a stop while waiting as a broken tool", async () => {
		const controller = new AbortController();
		const model = new MockLanguageModelV4({ doGenerate: [ask, answer("Should not run.")] });

		const result = await runAgent({
			model,
			sandbox,
			messages: [{ role: "user", content: "Build it" }],
			signal: controller.signal,
			checkBeforeFinish: false,
			askUser: async () =>
				new Promise((_, reject) => {
					controller.abort();
					const error = new Error("The run was stopped.");
					error.name = "AbortError";
					reject(error);
				}),
		});

		expect(result.stoppedBy).toBe("aborted");
	});
});
