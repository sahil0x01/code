import type { Sandbox } from "@prefill/sandbox";
import { experimental_createSteering as createSteering } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { runAgent } from "./agent";
import { compacted } from "./compact";
import { answer, toolCalls, usage } from "./testing";

const ok = (stdout = "") => ({ stdout, stderr: "", exitCode: 0, timedOut: false, truncated: false });
const sandbox: Sandbox = {
	id: "fake",
	workdir: "/w",
	exec: async (command) => ok(command.startsWith("if [ -d") ? "file 10" : ""),
	readFile: async () => new TextEncoder().encode("contents\n"),
	writeFile: async () => {},
	destroy: async () => {},
};

const read = (path: string) => toolCalls({ name: "read", input: { path } });
const ask = [{ role: "user" as const, content: "Make the button" }];
const sent = (model: MockLanguageModelV4, call: number) => JSON.stringify(model.doGenerateCalls[call]?.prompt);

describe("steering", () => {
	it("reads a message sent during a step before the next one", async () => {
		const steering = createSteering();
		let outcome: ReturnType<typeof steering.steer> | undefined;
		const replies = [read("a.ts"), answer("Made it blue.")];
		const model = new MockLanguageModelV4({
			doGenerate: async () => {
				if (!outcome) outcome = steering.steer("Make it blue", { id: "m1" });
				return replies.shift() ?? answer("?");
			},
		});

		const result = await runAgent({ model, sandbox, messages: ask, steering });

		expect(result).toMatchObject({ text: "Made it blue.", stoppedBy: "completed" });
		expect(sent(model, 0)).not.toContain("Make it blue");
		expect(sent(model, 1)).toContain("Make it blue");
		expect(await outcome).toMatchObject({ type: "delivered", id: "m1", stepNumber: 1 });
	});

	it("carries on when a message comes as the agent finishes", async () => {
		const steering = createSteering();
		const replies = [answer("Made it."), answer("Made it blue too.")];
		const model = new MockLanguageModelV4({
			doGenerate: async () => {
				if (replies.length === 2) void steering.steer("Make it blue");
				return replies.shift() ?? answer("?");
			},
		});

		const result = await runAgent({ model, sandbox, messages: ask, steering });

		expect(result.text).toBe("Made it blue too.");
		expect(model.doGenerateCalls).toHaveLength(2);
	});

	it("keeps a message read in the step that compacts", async () => {
		const steering = createSteering();
		let outcome: ReturnType<typeof steering.steer> | undefined;
		const replies = [{ ...read("a.ts"), usage: usage(9_000) }, answer("NOTES"), answer("Done.")];
		const model = new MockLanguageModelV4({
			doGenerate: async () => {
				if (!outcome) outcome = steering.steer("Make it blue", { id: "m1" });
				return replies.shift() ?? answer("?");
			},
		});

		const result = await runAgent({ model, sandbox, messages: ask, steering, contextTokens: 10_000 });

		expect(result.text).toBe("Done.");
		expect(sent(model, 1)).toContain("data to summarise");
		expect(sent(model, 2)).toContain("NOTES");
		expect(sent(model, 2)).toContain("Make it blue");
		expect(await outcome).toMatchObject({ type: "delivered", id: "m1" });
	});

	it("reads messages from an earlier attempt after the request", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [answer("Done.")] });

		await runAgent({ model, sandbox, messages: ask, steered: [{ role: "user", content: "Make it blue" }] });

		const prompt = sent(model, 0);
		expect(prompt.indexOf("Make it blue")).toBeGreaterThan(prompt.indexOf("Make the button"));
	});

	it("keeps what was sent during the work in the notes", () => {
		const [notes] = compacted(ask[0], "NOTES", [], [{ role: "user", content: "Make it blue" }]);
		expect(notes?.content).toContain("<sent_during_the_work>\nMake it blue\n</sent_during_the_work>");
	});
});
