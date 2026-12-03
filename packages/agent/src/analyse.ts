import { CHECK_COMMAND } from "./guards";

/**
 * Numbers about how a run went, worked out from the steps it recorded. They hold counts only,
 * never the text of a request, a file or an output, so they are safe to collect from real use.
 */

/** A recorded step, as the database keeps it. */
export type TraceStep = {
	stepIndex: number;
	finishReason: string;
	toolCalls: { id: string; name: string; input: unknown }[];
	toolResults: { id: string; name: string; output: string; isError: boolean }[];
	inputTokens: number;
	outputTokens: number;
	cachedInputTokens?: number;
	reasoningTokens?: number;
	/** Millionths of a dollar. */
	cost?: number;
	/** When the step was saved. */
	at?: Date | string | number;
};

export type RunMetrics = {
	steps: number;
	toolCalls: number;
	/** Calls per tool. */
	tools: Record<string, number>;
	inputTokens: number;
	outputTokens: number;
	cachedInputTokens: number;
	cost: number;
	/** The largest input of any step: how big the context got. */
	peakContext: number;
	/** Times the input shrank sharply, which is what a compaction looks like. */
	contextDrops: number;
	seconds?: number;

	// Where the steps went.
	stepsBeforeFirstChange?: number;
	stepsAfterLastChange?: number;
	changes: number;
	/** Steps with two or more tool calls. */
	batchedSteps: number;
	/** Steps that called nothing, apart from the last. */
	talkOnlySteps: number;
	/** Steps in which every call failed. */
	failedSteps: number;

	// Waste.
	repeatedReads: number;
	identicalSearches: number;
	fileWorkViaBash: number;
	/** Commands that write a file through the shell (a redirect, a heredoc, tee, sed -i). */
	fileWritesViaBash: number;
	/** What bash commands were, by well-known command name. Anything else is counted as "other". */
	bashVerbs: Record<string, number>;
	bigResults: number;
	resultChars: number;

	// Failures.
	toolErrors: Record<string, number>;
	commandFailures: number;
	syntaxFailures: number;

	// Edits.
	edits: number;
	looseEdits: number;

	// Checking.
	checks: number;
	/** The work ended with a check that passed and nothing changed after it. */
	endedVerified: boolean;
	endedFailing: boolean;
	helpers: Record<string, number>;
};

const CHANGES = new Set(["edit", "multi_edit", "write"]);
const EDITS = new Set(["edit", "multi_edit"]);
const SEARCHES = new Set(["grep", "glob", "list"]);
// What the dedicated tools are for. Done through bash it costs more and reads worse.
const FILE_WORK = /^\s*(?:cd\s+\S+\s*&&\s*)?(?:cat|head|tail|ls|find|grep|rg|wc|sed\s+-n|awk)\b/;
const BIG_RESULT = 9_900; // Stored results are cut at 10,000 characters.
const FAILED_COMMAND = /\[(?:exit code: [1-9]\d*|timed out)/;

const pathOf = (input: unknown) => (input as { path?: unknown } | undefined)?.path;
const commandOf = (input: unknown) => (input as { command?: unknown } | undefined)?.command;

// Only these names are ever reported. A script or tool of the user's own is counted as "other",
// so no name from a project can end up in a report.
const KNOWN_VERBS = new Set([
	"cat", "head", "tail", "ls", "find", "grep", "rg", "sed", "awk", "wc", "sort", "diff", "tree",
	"echo", "printf", "tee", "mkdir", "rm", "mv", "cp", "touch", "chmod", "ln", "cd", "pwd", "test", "true",
	"git", "gh", "npm", "pnpm", "yarn", "bun", "npx", "node", "deno", "tsc", "vitest", "jest", "eslint", "prettier", "biome",
	"python", "python3", "pip", "pip3", "uv", "pytest", "ruff", "cargo", "rustc", "go", "make", "mvn", "gradle", "dotnet", "ruby", "bundle", "php", "composer",
	"docker", "docker-compose", "curl", "wget", "sleep", "kill", "ps", "lsof", "timeout", "export", "source", "which", "env", "tar", "unzip", "base64", "jq", "psql",
]);

/** The command names a shell command runs, in order. A heredoc's body is not looked at. */
export function verbsOf(command: string): string[] {
	const lines = command.split("\n");
	const heredoc = lines.findIndex((line) => /<<-?\s*['"]?\w+/.test(line));
	const text = (heredoc === -1 ? lines : lines.slice(0, heredoc + 1)).join("\n");
	return text
		.split(/&&|\|\||;|\||\n/)
		.flatMap((part) => {
			// Skip variable assignments, sudo, and a leading subshell or brace.
			const words = part.trim().replace(/^[({\s]+/, "").split(/\s+/);
			const word = words.find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) && w !== "sudo" && w !== "!");
			if (!word) return [];
			const name = word.split("/").at(-1) ?? word;
			return [KNOWN_VERBS.has(name) ? name : "other"];
		});
}

const WRITES_FILE = /<<-?\s*['"]?\w+|(?:^|[^<>&\d])>>?\s*[^&\s>]|\btee\b|\bsed\s+(?:-[A-Za-z]*\s+)*-i/;

/** What kind of refusal a tool error is. Anything unknown is counted as "other". */
export function errorKind(tool: string, message: string) {
	if (EDITS.has(tool) || tool === "write") {
		if (/was not found/.test(message)) return "edit: text not found";
		if (/appears \d+ times/.test(message)) return "edit: several matches";
		if (/have not read|changed since you read/.test(message)) return "edit: file not read or changed";
		if (/identical/.test(message)) return "edit: no change";
	}
	if (tool === "read" && /not found/i.test(message)) return "read: file not found";
	if (tool === "read" && /is a directory/.test(message)) return "read: is a directory";
	if (/no budget|can be used \d+ times|ran out of room/.test(message)) return "helper: limit";
	if (/timed out|timeout/i.test(message)) return "timed out";
	return `${tool}: other`;
}

const time = (value: TraceStep["at"]) => (value === undefined ? undefined : new Date(value).getTime());

export function analyseRun(steps: TraceStep[]): RunMetrics {
	const ordered = [...steps].sort((a, b) => a.stepIndex - b.stepIndex);
	const m: RunMetrics = {
		steps: ordered.length,
		toolCalls: 0,
		tools: {},
		inputTokens: 0,
		outputTokens: 0,
		cachedInputTokens: 0,
		cost: 0,
		peakContext: 0,
		contextDrops: 0,
		changes: 0,
		batchedSteps: 0,
		talkOnlySteps: 0,
		failedSteps: 0,
		repeatedReads: 0,
		identicalSearches: 0,
		fileWorkViaBash: 0,
		fileWritesViaBash: 0,
		bashVerbs: {},
		bigResults: 0,
		resultChars: 0,
		toolErrors: {},
		commandFailures: 0,
		syntaxFailures: 0,
		edits: 0,
		looseEdits: 0,
		checks: 0,
		endedVerified: false,
		endedFailing: false,
		helpers: {},
	};
	// A read is a repeat only when nothing changed the file through our tools since the last one.
	const unchanged = new Map<string, boolean>();
	const seenSearch = new Set<string>();
	let firstChange: number | undefined;
	let lastChangeStep = -1;
	let lastChange = -1;
	let lastCheck = -1;
	let lastCheckFailed = false;
	let previousInput = 0;
	let order = 0;

	for (const [index, step] of ordered.entries()) {
		m.inputTokens += step.inputTokens;
		m.outputTokens += step.outputTokens;
		m.cachedInputTokens += step.cachedInputTokens ?? 0;
		m.cost += step.cost ?? 0;
		m.peakContext = Math.max(m.peakContext, step.inputTokens);
		if (previousInput > 20_000 && step.inputTokens < previousInput * 0.6) m.contextDrops++;
		previousInput = step.inputTokens;

		if (step.toolCalls.length >= 2) m.batchedSteps++;
		if (step.toolCalls.length === 0 && index < ordered.length - 1) m.talkOnlySteps++;
		const results = new Map(step.toolResults.map((result) => [result.id, result]));
		if (step.toolCalls.length > 0 && step.toolCalls.every((call) => results.get(call.id)?.isError)) m.failedSteps++;

		for (const call of step.toolCalls) {
			order++;
			m.toolCalls++;
			m.tools[call.name] = (m.tools[call.name] ?? 0) + 1;
			const result = results.get(call.id);
			const output = result?.output ?? "";
			m.resultChars += output.length;
			if (output.length >= BIG_RESULT) m.bigResults++;
			const failed = result?.isError === true;
			if (failed) {
				const kind = errorKind(call.name, output);
				m.toolErrors[kind] = (m.toolErrors[kind] ?? 0) + 1;
			}
			if (call.name === "task") {
				const kind = (call.input as { kind?: string } | undefined)?.kind ?? "unknown";
				m.helpers[kind] = (m.helpers[kind] ?? 0) + 1;
			}

			if (call.name === "read" && !failed) {
				const input = call.input as { path?: string; offset?: number; limit?: number } | undefined;
				const key = `${input?.path}|${input?.offset ?? ""}|${input?.limit ?? ""}`;
				if (unchanged.get(key)) m.repeatedReads++;
				unchanged.set(key, true);
			}
			if (SEARCHES.has(call.name) && !failed) {
				// A search repeats uselessly only when nothing changed in between.
				const key = `${call.name}:${JSON.stringify(call.input)}@${m.changes}`;
				if (seenSearch.has(key)) m.identicalSearches++;
				seenSearch.add(key);
			}
			if (EDITS.has(call.name)) m.edits++;
			if (CHANGES.has(call.name) && !failed) {
				m.changes++;
				firstChange ??= index;
				lastChange = order;
				lastChangeStep = index;
				const changed = pathOf(call.input);
				if (typeof changed === "string") {
					for (const key of unchanged.keys()) if (key.startsWith(`${changed}|`)) unchanged.set(key, false);
				}
				if (EDITS.has(call.name) && /matched ignoring/.test(output)) m.looseEdits++;
				if (/\[syntax check failed/.test(output)) m.syntaxFailures++;
			}

			if (call.name === "bash") {
				const command = commandOf(call.input);
				if (typeof command === "string") {
					const commandFailed = failed || FAILED_COMMAND.test(output);
					if (!failed && commandFailed) m.commandFailures++;
					if (FILE_WORK.test(command)) m.fileWorkViaBash++;
					if (WRITES_FILE.test(command)) m.fileWritesViaBash++;
					for (const verb of verbsOf(command)) m.bashVerbs[verb] = (m.bashVerbs[verb] ?? 0) + 1;
					if (CHECK_COMMAND.test(command)) {
						m.checks++;
						lastCheck = order;
						lastCheckFailed = commandFailed;
					}
				}
			}
			if (call.name === "check_app") {
				m.checks++;
				lastCheck = order;
				lastCheckFailed = failed;
			}
		}
	}

	if (firstChange !== undefined) {
		m.stepsBeforeFirstChange = firstChange;
		m.stepsAfterLastChange = ordered.length - 1 - lastChangeStep;
		m.endedVerified = lastCheck > lastChange && !lastCheckFailed;
		m.endedFailing = lastCheck > lastChange && lastCheckFailed;
	}
	const first = time(ordered[0]?.at);
	const last = time(ordered.at(-1)?.at);
	if (first !== undefined && last !== undefined) m.seconds = Math.round((last - first) / 1000);
	return m;
}

// ---- Across runs ----------------------------------------------------------------------------

export type Spread = { mean: number; median: number; p90: number };

function spread(values: number[]): Spread {
	if (values.length === 0) return { mean: 0, median: 0, p90: 0 };
	const sorted = [...values].sort((a, b) => a - b);
	const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] as number;
	return { mean: values.reduce((sum, value) => sum + value, 0) / values.length, median: at(0.5), p90: at(0.9) };
}

const sum = (runs: RunMetrics[], pick: (run: RunMetrics) => number) => runs.reduce((total, run) => total + pick(run), 0);

function merge(runs: RunMetrics[], pick: (run: RunMetrics) => Record<string, number>) {
	const total: Record<string, number> = {};
	for (const run of runs) for (const [key, value] of Object.entries(pick(run))) total[key] = (total[key] ?? 0) + value;
	return Object.entries(total).sort((a, b) => b[1] - a[1]);
}

/** A report in plain text for a group of runs. */
export function renderReport(title: string, runs: RunMetrics[]) {
	if (runs.length === 0) return `${title}\n  no runs`;
	const n = runs.length;
	const per = (pick: (run: RunMetrics) => number) => spread(runs.map(pick));
	const fmt = (value: number) => (value >= 100 ? Math.round(value).toLocaleString() : value.toFixed(1));
	const line = (label: string, s: Spread, show = fmt) =>
		`  ${label.padEnd(34)} mean ${show(s.mean).padStart(9)}   median ${show(s.median).padStart(9)}   p90 ${show(s.p90).padStart(9)}`;
	const rate = (label: string, count: number, of = n) =>
		`  ${label.padEnd(34)} ${count} of ${of} (${((count / Math.max(1, of)) * 100).toFixed(0)}%)`;
	const input = sum(runs, (run) => run.inputTokens);
	const calls = sum(runs, (run) => run.toolCalls);
	const steps = sum(runs, (run) => run.steps);
	const withChange = runs.filter((run) => run.stepsBeforeFirstChange !== undefined);
	const out: string[] = [`${title} (${n} runs, ${steps} steps, ${calls} tool calls)`, "", "Size"];
	out.push(
		line("steps", per((run) => run.steps)),
		line("input tokens", per((run) => run.inputTokens)),
		line("output tokens", per((run) => run.outputTokens)),
		line("peak context (tokens)", per((run) => run.peakContext)),
		line("cost, dollars", per((run) => run.cost / 1_000_000), (value) => value.toFixed(3)),
		`  ${"cached share of input".padEnd(34)} ${((sum(runs, (run) => run.cachedInputTokens) / Math.max(1, input)) * 100).toFixed(0)}%`,
		rate("runs that compacted", runs.filter((run) => run.contextDrops > 0).length),
	);
	const timed = runs.flatMap((run) => (run.seconds === undefined ? [] : [run.seconds / 60]));
	if (timed.length > 0) out.push(line("minutes", spread(timed)));

	out.push("", "Where the steps go");
	if (withChange.length > 0) {
		out.push(
			line("steps before the first change", spread(withChange.map((run) => run.stepsBeforeFirstChange as number))),
			line("steps after the last change", spread(withChange.map((run) => run.stepsAfterLastChange as number))),
		);
	}
	out.push(
		rate("runs that changed nothing", n - withChange.length),
		`  ${"steps with 2+ calls (batching)".padEnd(34)} ${((sum(runs, (run) => run.batchedSteps) / Math.max(1, steps)) * 100).toFixed(0)}% of steps`,
		`  ${"calls per step".padEnd(34)} ${(calls / Math.max(1, steps)).toFixed(2)}`,
	);

	out.push("", "Waste, per run");
	out.push(
		line("repeated reads (nothing changed)", per((run) => run.repeatedReads)),
		line("identical searches", per((run) => run.identicalSearches)),
		line("file work through bash", per((run) => run.fileWorkViaBash)),
		line("files written through bash", per((run) => run.fileWritesViaBash)),
		line("steps where every call failed", per((run) => run.failedSteps)),
		line("steps with no call", per((run) => run.talkOnlySteps)),
		line("results cut at the size limit", per((run) => run.bigResults)),
		line("failed commands", per((run) => run.commandFailures)),
	);

	const edits = sum(runs, (run) => run.edits);
	const editErrors = merge(runs, (run) =>
		Object.fromEntries(Object.entries(run.toolErrors).filter(([key]) => key.startsWith("edit:"))),
	);
	out.push("", "Edits", `  ${"edit calls".padEnd(34)} ${edits}  (${(edits / n).toFixed(1)} per run)`);
	out.push(`  ${"matched only loosely".padEnd(34)} ${sum(runs, (run) => run.looseEdits)}`);
	for (const [kind, count] of editErrors) {
		out.push(`  ${kind.padEnd(34)} ${count}  (${((count / Math.max(1, edits)) * 100).toFixed(0)}% of edit calls)`);
	}
	out.push(`  ${"syntax check failures".padEnd(34)} ${sum(runs, (run) => run.syntaxFailures)}`);

	out.push("", "Checking");
	out.push(
		rate("runs that ran a check", runs.filter((run) => run.checks > 0).length),
		rate("changed code, ended verified", withChange.filter((run) => run.endedVerified).length, withChange.length),
		rate("changed code, ended failing", withChange.filter((run) => run.endedFailing).length, withChange.length),
		rate("changed code, never checked", withChange.filter((run) => run.checks === 0).length, withChange.length),
	);

	out.push("", "Tool use (calls, share of all calls)");
	for (const [tool, count] of merge(runs, (run) => run.tools).slice(0, 12)) {
		out.push(`  ${tool.padEnd(34)} ${String(count).padStart(6)}  ${((count / Math.max(1, calls)) * 100).toFixed(0)}%`);
	}
	const helpers = merge(runs, (run) => run.helpers);
	if (helpers.length > 0) out.push(`  helpers: ${helpers.map(([kind, count]) => `${kind} ${count}`).join(", ")}`);

	const verbs = merge(runs, (run) => run.bashVerbs);
	if (verbs.length > 0) {
		const total = verbs.reduce((all, [, count]) => all + count, 0);
		out.push("", "What bash was used for (command names, share of all commands)");
		for (const [verb, count] of verbs.slice(0, 15)) {
			out.push(`  ${verb.padEnd(34)} ${String(count).padStart(6)}  ${((count / Math.max(1, total)) * 100).toFixed(0)}%`);
		}
	}

	const errors = merge(runs, (run) => run.toolErrors).filter(([kind]) => !kind.startsWith("edit:"));
	if (errors.length > 0) {
		out.push("", "Other tool errors");
		for (const [kind, count] of errors.slice(0, 10)) out.push(`  ${kind.padEnd(34)} ${count}`);
	}
	return out.join("\n");
}
