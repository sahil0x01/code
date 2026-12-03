import type { Sandbox } from "@prefill/sandbox";
import type { ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { runAgent } from "./agent";
import { CLEARED, compacted, trimmed } from "./compact";
import { writesFileByHand } from "./guards";
import { answer, toolCalls } from "./testing";
import { contextTools } from "./tools/context";

const ok = (stdout = "", exitCode = 0) => ({ stdout, stderr: "", exitCode, timedOut: false, truncated: false });

/** A sandbox where every file is missing and every command except a path probe fails or passes as told. */
const fake = (exitCode = 0): Sandbox => ({
	id: "fake",
	workdir: "/w",
	exec: async (command) => (command.startsWith("if [ -d") ? ok("missing") : ok("", exitCode)),
	readFile: async () => new TextEncoder().encode(""),
	writeFile: async () => {},
	destroy: async () => {},
});

const ask: ModelMessage[] = [{ role: "user", content: "Add a note" }];
const write = () => toolCalls({ name: "write", input: { path: "note.txt", content: "hi" } });
const bash = (command: string) => toolCalls({ name: "bash", input: { command } });
const sent = (model: MockLanguageModelV4, call: number) => JSON.stringify(model.doGenerateCalls[call]?.prompt);

describe("checking before finishing", () => {
	it("asks for a check when code changed and none ran, then lets the agent finish", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [write(), answer("Done."), bash("npm test"), answer("Done and tested.")],
		});
		const result = await runAgent({ model, sandbox: fake(), messages: ask });

		expect(model.doGenerateCalls).toHaveLength(4);
		expect(sent(model, 2)).toContain("have not run a test, build");
		expect(result.text).toBe("Done and tested.");
	});

	it("says nothing when a check ran after the last change", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [write(), bash("pnpm vitest run"), answer("Done.")],
		});
		await runAgent({ model, sandbox: fake(), messages: ask });
		expect(model.doGenerateCalls).toHaveLength(3);
		expect(sent(model, 2)).not.toContain("Automatic note");
	});

	it("asks again when the last check failed, but only once for each kind", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [write(), bash("npm test"), answer("Done."), answer("Still failing, sorry."), answer("never read")],
		});
		const result = await runAgent({ model, sandbox: fake(1), messages: ask });
		expect(sent(model, 3)).toContain("last check you ran failed");
		expect(result.text).toBe("Still failing, sorry.");
		expect(model.doGenerateCalls).toHaveLength(4);
	});

	it("leaves an answer alone when nothing was changed", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [bash("ls"), answer("Nothing to do.")] });
		await runAgent({ model, sandbox: fake(), messages: ask });
		expect(model.doGenerateCalls).toHaveLength(2);
	});

	it("can be turned off", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [write(), answer("Done.")] });
		await runAgent({ model, sandbox: fake(), messages: ask, checkBeforeFinish: false });
		expect(model.doGenerateCalls).toHaveLength(2);
	});
});

describe("announcing a step without taking it", () => {
	it("tells the model to make the call when it says it will and stops", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [
				answer("The site returned no results and may be private. Let's try fetching directly."),
				bash("ls"),
				answer("Listed the folder."),
			],
		});
		const result = await runAgent({ model, sandbox: fake(), messages: ask });
		expect(sent(model, 1)).toContain("made no tool call");
		expect(model.doGenerateCalls).toHaveLength(3);
		expect(result.text).toBe("Listed the folder.");
	});

	it("leaves a finished answer alone, and gives up after a few tries", async () => {
		const done = new MockLanguageModelV4({ doGenerate: [answer("All done. The note is in place.")] });
		await runAgent({ model: done, sandbox: fake(), messages: ask });
		expect(done.doGenerateCalls).toHaveLength(1);

		const stuck = new MockLanguageModelV4({ doGenerate: Array.from({ length: 6 }, () => answer("Let me look.")) });
		await runAgent({ model: stuck, sandbox: fake(), messages: ask });
		expect(stuck.doGenerateCalls).toHaveLength(4);
	});
});

describe("a call that keeps failing", () => {
	it("tells the model to change approach after three identical failures", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [bash("make it work"), bash("make it work"), bash("make it work"), answer("Gave up.")],
		});
		await runAgent({ model, sandbox: fake(2), messages: ask });
		expect(sent(model, 2)).not.toContain("same call three times");
		expect(sent(model, 3)).toContain("same call three times");
	});

	it("does not say it when the calls differ", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [bash("a"), bash("b"), bash("c"), answer("Done.")],
		});
		await runAgent({ model, sandbox: fake(2), messages: ask });
		expect(sent(model, 3)).not.toContain("same call three times");
	});
});

describe("files written through the shell", () => {
	it("tells a hand-written file from ordinary output", () => {
		const yes = ["cat > a.py <<'EOF'\nx\nEOF", "echo hi > a.txt", "printf '%s' x >> notes.md", "tee x.txt <<EOF\nz\nEOF"];
		const no = ["npm test > /tmp/out.log 2>&1", "ls > /dev/null", "echo done", "cat a.py", "python3 - <<'EOF'\nprint(1)\nEOF", "make 2>&1 | tail -5"];
		for (const command of yes) expect(writesFileByHand(command), command).toBe(true);
		for (const command of no) expect(writesFileByHand(command), command).toBe(false);
	});

	const heredoc = (name: string) => bash(`cat > ${name} <<'EOF'\nhello\nEOF`);

	it("reminds the model of the write tool after two such files, once", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [heredoc("a.txt"), heredoc("b.txt"), heredoc("c.txt"), bash("npm test"), answer("Done.")],
		});
		await runAgent({ model, sandbox: fake(), messages: ask, checkBeforeFinish: false });
		expect(sent(model, 1)).not.toContain("written 2 files through bash");
		expect(sent(model, 2)).toContain("written 2 files through bash");
		expect(sent(model, 3)).toContain("written 2 files through bash");
		expect(sent(model, 4).match(/written \d+ files through bash/g)).toHaveLength(1);
	});

	it("leaves ordinary commands and a model that uses the write tool alone", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [bash("npm test > /tmp/out.log 2>&1"), bash("echo done"), bash("ls > /dev/null"), write(), write(), answer("Done.")],
		});
		await runAgent({ model, sandbox: fake(), messages: ask, checkBeforeFinish: false });
		expect(sent(model, 5)).not.toContain("through bash");
	});

	it("does not run on a read-only turn", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [heredoc("a.txt"), heredoc("b.txt"), heredoc("c.txt"), answer("Done.")],
		});
		await runAgent({ model, sandbox: fake(), messages: ask, readOnly: true, checkBeforeFinish: false });
		expect(sent(model, 3)).not.toContain("through bash");
	});
});

describe("the checklist", () => {
	it("survives compaction in the notes", () => {
		const [first] = compacted(undefined, "NOTES", [], [], "[x] Read\n[~] Edit");
		expect(JSON.stringify(first)).toContain("<your_checklist>\\n[x] Read\\n[~] Edit");
	});
});

describe("clearing old output", () => {
	const big = "x".repeat(3000);
	const result = (id: string, name: string, value: string): ModelMessage => ({
		role: "tool",
		content: [{ type: "tool-result", toolCallId: id, toolName: name, output: { type: "text", value } }],
	});

	it("clears old bulk output but keeps recent results and edits", () => {
		const messages: ModelMessage[] = [
			{ role: "user", content: "go" },
			result("1", "read", big),
			result("2", "edit", big),
			result("3", "read", "small"),
			result("4", "grep", big),
			result("5", "bash", big),
			result("6", "read", big),
			result("7", "bash", big),
		];
		const out = trimmed(messages);
		const text = JSON.stringify(out);
		expect(out).not.toBeNull();
		// The first three tool messages are old; only the large re-fetchable one is cleared.
		expect(text.split(CLEARED).length - 1).toBe(1);
		expect(JSON.stringify(out?.[2])).toContain("xxx");
		expect(JSON.stringify(out?.[7])).toContain("xxx");
		// Doing it twice changes nothing more.
		expect(trimmed(out as ModelMessage[])).toBeNull();
	});

	it("does nothing to a short history", () => {
		expect(trimmed([{ role: "user", content: "go" }, result("1", "read", big)])).toBeNull();
	});
});

describe("a large change", () => {
	const bigWrite = () => toolCalls({ name: "write", input: { path: "big.ts", content: "x\n".repeat(80) } });

	it("asks for a review before finishing when a base commit is known", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [bigWrite(), bash("npm test"), answer("Done."), answer("Reviewed.")],
		});
		await runAgent({ model, sandbox: fake(), messages: ask, baseSha: "abc" });
		expect(sent(model, 3)).toContain("no one has reviewed it");
	});

	it("does not when a review already happened or there is nothing to compare with", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [bigWrite(), bash("npm test"), answer("Done.")] });
		await runAgent({ model, sandbox: fake(), messages: ask });
		expect(model.doGenerateCalls).toHaveLength(3);
	});
});

describe("the project notes", () => {
	const notes = (saved: string[] = [], problem: string | null = null, plans: string[] = []) =>
		contextTools({
			savePlan: async (text) => {
				plans.push(text);
				return problem;
			},
			update: async (section, text, mode) => {
				saved.push(`${section}/${mode}: ${text}`);
				return problem;
			},
			clean: (text) => text.replaceAll("sk-secret", "[hidden]"),
		});
	const update = (content = "Added a note file.") =>
		toolCalls({ name: "update_context", input: { section: "status", content } });

	it("saves a section, with secrets hidden", async () => {
		const saved: string[] = [];
		const model = new MockLanguageModelV4({
			doGenerate: [update("key is sk-secret"), answer("Done.")],
		});
		await runAgent({ model, sandbox: fake(), messages: ask, tools: notes(saved), checkBeforeFinish: false });
		expect(saved).toEqual(["status/replace: key is [hidden]"]);
	});

	it("saves the chat's whole plan, with secrets hidden", async () => {
		const plans: string[] = [];
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "write_plan", input: { content: "## Goal\n- [ ] ship it with sk-secret" } }),
				answer("Planned."),
			],
		});
		await runAgent({ model, sandbox: fake(), messages: ask, tools: notes([], null, plans), checkBeforeFinish: false });
		expect(plans).toEqual(["## Goal\n- [ ] ship it with [hidden]"]);
	});

	it("shows the model a problem with saving, and does not stop", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [update(), answer("Could not save.")],
		});
		const result = await runAgent({
			model,
			sandbox: fake(),
			messages: ask,
			tools: notes([], "The notes would be too long."),
			checkBeforeFinish: false,
		});
		expect(sent(model, 1)).toContain("The notes would be too long.");
		expect(result.text).toBe("Could not save.");
	});

	it("asks for an update when code changed and the notes were not touched", async () => {
		const saved: string[] = [];
		const model = new MockLanguageModelV4({
			doGenerate: [write(), bash("npm test"), answer("Done."), update(), answer("Done, notes updated.")],
		});
		const result = await runAgent({ model, sandbox: fake(), messages: ask, tools: notes(saved) });
		expect(sent(model, 3)).toContain("did not update its shared notes");
		expect(saved).toHaveLength(1);
		expect(result.text).toBe("Done, notes updated.");
	});

	it("asks for the chat's plan to be brought up to date after several changes, even when passed as extra tools", async () => {
		const plans: string[] = [];
		const planned = toolCalls({ name: "write_plan", input: { content: "- [x] all three files" } });
		const model = new MockLanguageModelV4({
			doGenerate: [write(), write(), write(), bash("npm test"), answer("Done."), planned, update(), answer("Done."), answer("Done.")],
		});
		await runAgent({
			model,
			sandbox: fake(),
			messages: ask,
			// Read-only turns take these as web tools, so the nudges must look there too.
			webTools: notes([], null, plans),
		});
		expect(sent(model, 5)).toContain("This chat's plan is out of date");
		expect(plans).toEqual(["- [x] all three files"]);
	});

	it("does not ask when the notes were updated, or when nothing changed", async () => {
		const updated = new MockLanguageModelV4({
			doGenerate: [write(), bash("npm test"), update(), answer("Done.")],
		});
		await runAgent({ model: updated, sandbox: fake(), messages: ask, tools: notes() });
		expect(updated.doGenerateCalls).toHaveLength(4);

		const unchanged = new MockLanguageModelV4({ doGenerate: [bash("ls"), answer("Just looked.")] });
		await runAgent({ model: unchanged, sandbox: fake(), messages: ask, tools: notes() });
		expect(unchanged.doGenerateCalls).toHaveLength(2);
	});
});

describe("beforeFinish", () => {
	it("sends what the hook says and lets the agent carry on, at most three times", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [answer("Done."), answer("Done again."), answer("Still done."), answer("Really done."), answer("never read")],
		});
		let asked = 0;
		const result = await runAgent({
			model,
			sandbox: fake(),
			messages: ask,
			beforeFinish: async () => (++asked, "[Automatic note] Write the demo."),
		});
		expect(asked).toBe(3);
		expect(sent(model, 1)).toContain("Write the demo.");
		expect(result.text).toBe("Really done.");
		expect(model.doGenerateCalls).toHaveLength(4);
	});

	it("finishes at once when the hook has nothing to say", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [answer("Done.")] });
		await runAgent({ model, sandbox: fake(), messages: ask, beforeFinish: async () => null });
		expect(model.doGenerateCalls).toHaveLength(1);
	});
});
