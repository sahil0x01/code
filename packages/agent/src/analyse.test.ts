import { describe, expect, it } from "vitest";
import { analyseRun, errorKind, renderReport, type TraceStep, verbsOf } from "./analyse";

let id = 0;
type Call = [name: string, input: unknown, output?: string, isError?: boolean];

/** A step from calls, with the results they got. */
function step(index: number, calls: Call[], extra: Partial<TraceStep> = {}): TraceStep {
	const ids = calls.map(() => `c${++id}`);
	return {
		stepIndex: index,
		finishReason: calls.length > 0 ? "tool-calls" : "stop",
		toolCalls: calls.map(([name, input], at) => ({ id: ids[at] as string, name, input })),
		toolResults: calls.map(([name, , output = "ok", isError = false], at) => ({ id: ids[at] as string, name, output, isError })),
		inputTokens: 1000,
		outputTokens: 100,
		cachedInputTokens: 800,
		...extra,
	};
}

describe("analyseRun", () => {
	const run = analyseRun([
		step(0, [["read", { path: "a.ts" }], ["grep", { pattern: "x" }]]),
		step(1, [["read", { path: "a.ts" }]]), // read again, nothing changed
		step(2, [["grep", { pattern: "x" }]]), // same search, nothing changed
		step(3, [["bash", { command: "cat a.ts | head" }]]),
		step(4, [["edit", { path: "a.ts" }, "oldString was not found in a.ts.", true]]),
		step(5, [["edit", { path: "a.ts" }, "Edited a.ts: replaced 1 occurrence (matched ignoring indentation; check the result below)."]]),
		step(6, [["read", { path: "a.ts" }]]), // changed since, so not a repeat
		step(7, [["bash", { command: "pnpm test" }, "FAIL\n[exit code: 1]"]]),
		step(8, [["edit", { path: "a.ts" }, "Edited a.ts: replaced 1 occurrence."]]),
		step(9, [["bash", { command: "pnpm test" }, "ok"]]),
		step(10, []),
	]);

	it("counts calls, steps and batching", () => {
		expect(run.steps).toBe(11);
		expect(run.toolCalls).toBe(11);
		expect(run.tools.read).toBe(3);
		expect(run.batchedSteps).toBe(1);
	});

	it("finds repeated reads and searches only when nothing changed", () => {
		expect(run.repeatedReads).toBe(1);
		expect(run.identicalSearches).toBe(1);
	});

	it("counts file work done through bash", () => {
		expect(run.fileWorkViaBash).toBe(1);
	});

	it("counts edits by outcome", () => {
		expect(run.edits).toBe(3);
		expect(run.looseEdits).toBe(1);
		expect(run.toolErrors["edit: text not found"]).toBe(1);
		expect(run.failedSteps).toBe(1);
	});

	it("tracks checking and where the steps went", () => {
		expect(run.commandFailures).toBe(1);
		expect(run.checks).toBe(2);
		expect(run.endedVerified).toBe(true);
		expect(run.endedFailing).toBe(false);
		expect(run.stepsBeforeFirstChange).toBe(5);
		expect(run.stepsAfterLastChange).toBe(2);
	});

	it("says a run ended failing when the last check failed after the last change", () => {
		const bad = analyseRun([step(0, [["edit", { path: "a" }]]), step(1, [["bash", { command: "npm test" }, "[exit code: 1]"]])]);
		expect(bad.endedFailing).toBe(true);
		expect(bad.endedVerified).toBe(false);
	});

	it("sees a compaction as a sharp drop in input", () => {
		const compacted = analyseRun([
			step(0, [["read", { path: "a" }]], { inputTokens: 90_000 }),
			step(1, [["read", { path: "b" }]], { inputTokens: 20_000 }),
		]);
		expect(compacted.contextDrops).toBe(1);
		expect(compacted.peakContext).toBe(90_000);
	});

	it("times a run from its steps", () => {
		const timed = analyseRun([step(0, [], { at: "2026-01-01T00:00:00Z" }), step(1, [], { at: "2026-01-01T00:02:30Z" })]);
		expect(timed.seconds).toBe(150);
	});
});

describe("errorKind", () => {
	it("sorts refusals into kinds without keeping their text", () => {
		expect(errorKind("edit", "oldString appears 3 times in x")).toBe("edit: several matches");
		expect(errorKind("edit", "You have not read x yet.")).toBe("edit: file not read or changed");
		expect(errorKind("read", "File not found: x")).toBe("read: file not found");
		expect(errorKind("grep", "something odd")).toBe("grep: other");
	});
});

describe("renderReport", () => {
	it("holds counts and no text from the steps", () => {
		const secret = "SECRET-FILE-NAME.ts";
		const text = renderReport("All", [analyseRun([step(0, [["read", { path: secret }, "contents SECRET-BODY"]]), step(1, [])])]);
		expect(text).toContain("1 runs");
		expect(text).toContain("Waste, per run");
		expect(text).not.toContain("SECRET");
	});

	it("copes with no runs", () => {
		expect(renderReport("None", [])).toContain("no runs");
	});
});

describe("verbsOf", () => {
	it("lists the command names of a chain, skipping assignments and sudo", () => {
		expect(verbsOf("cd app && NODE_ENV=test npm test | tail -5; sudo ls")).toEqual(["cd", "npm", "tail", "ls"]);
	});

	it("names only well-known commands and never a project's own", () => {
		expect(verbsOf("./deploy-acme-secret.sh && /usr/bin/git status")).toEqual(["other", "git"]);
	});

	it("does not read the body of a heredoc", () => {
		const verbs = verbsOf("cat > app.py <<'EOF'\nimport os\nrm -rf everything\nEOF");
		expect(verbs).toEqual(["cat"]);
	});
});

describe("files written through bash", () => {
	const wrote = (command: string) =>
		analyseRun([step(0, [["bash", { command }]])]).fileWritesViaBash;
	it("counts redirects, heredocs, tee and sed -i, but not reads or comparisons", () => {
		expect(wrote("cat > a.py <<'EOF'\nx\nEOF")).toBe(1);
		expect(wrote("echo hi >> log.txt")).toBe(1);
		expect(wrote("ls | tee out.txt")).toBe(1);
		expect(wrote("sed -i 's/a/b/' f")).toBe(1);
		expect(wrote("npm test 2>&1 | tail")).toBe(0);
		expect(wrote("cat a.py")).toBe(0);
	});

	it("keeps verbs in the report without the secret names", () => {
		const text = renderReport("All", [analyseRun([step(0, [["bash", { command: "./secret-tool --go && git status" }]]), step(1, [])])]);
		expect(text).toContain("git");
		expect(text).not.toContain("secret-tool");
	});
});
