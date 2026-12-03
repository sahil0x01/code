import type { AgentStep } from "./agent";

const CHANGES = new Set(["edit", "multi_edit", "write"]);
const CHECK_TOOLS = new Set(["check_app"]);
export const CHECK_COMMAND =
	/\b(tests?|vitest|jest|pytest|mocha|tsc|typecheck|type-check|lint|eslint|biome|ruff|mypy|pyright|build|check|rspec|phpunit|gradle|mvn|ctest|playwright|clippy|make|cargo (?:check|test|build)|go (?:test|build|vet)|dotnet (?:test|build))\b/i;
const FAILED = /\[(?:exit code: [1-9]\d*|timed out)/;

type Call = { name: string; input: unknown; failed: boolean };

const textOf = (output: unknown) => (typeof output === "string" ? output : (JSON.stringify(output) ?? ""));

/** Every tool call of a step in order, with whether it failed. */
function callsOf(step: AgentStep): Call[] {
	const errors = new Set(step.content.flatMap((part) => (part.type === "tool-error" ? [part.toolCallId] : [])));
	const outputs = new Map(step.toolResults.map((result) => [result.toolCallId, textOf(result.output)]));
	return step.toolCalls.map((call) => ({
		name: call.toolName,
		input: call.input,
		failed: errors.has(call.toolCallId) || FAILED.test(outputs.get(call.toolCallId) ?? ""),
	}));
}

const signature = (call: Call) => `${call.name}:${JSON.stringify(call.input)}`;

/** The call the model has made and seen fail in each of its last three steps, if any. */
export function repeatedFailure(steps: AgentStep[]): string | undefined {
	if (steps.length < 3) return undefined;
	const recent = steps.slice(-3).map((step) => new Set(callsOf(step).flatMap((call) => (call.failed ? [signature(call)] : []))));
	return [...recent[0]].find((sig) => recent[1].has(sig) && recent[2].has(sig));
}

/**
 * Whether the work ends with changes nobody checked: "unverified" when code changed and no
 * test, build or other check ran since, "failing" when the last check failed and nothing
 * changed after it.
 */
export function checkState(steps: AgentStep[]): "none" | "unverified" | "failing" {
	let lastChange = -1;
	let lastCheck = -1;
	let checkFailed = false;
	let index = 0;
	for (const step of steps) {
		for (const call of callsOf(step)) {
			index++;
			if (CHANGES.has(call.name) && !call.failed) lastChange = index;
			const command = (call.input as { command?: unknown } | undefined)?.command;
			const isCheck =
				CHECK_TOOLS.has(call.name) || (call.name === "bash" && typeof command === "string" && CHECK_COMMAND.test(command));
			if (isCheck) {
				lastCheck = index;
				checkFailed = call.failed;
			}
		}
	}
	if (lastChange === -1) return "none";
	if (lastCheck < lastChange) return "unverified";
	return checkFailed ? "failing" : "none";
}

const LARGE_CHANGE_LINES = 60;
const lines = (value: unknown) => (typeof value === "string" && value !== "" ? value.split("\n").length : 0);

/** A big change that no helper has reviewed. */
export function needsReview(steps: AgentStep[]): boolean {
	let changed = 0;
	for (const step of steps) {
		for (const call of step.toolCalls) {
			if (call.toolName === "task" && (call.input as { kind?: string } | undefined)?.kind === "review") return false;
			const input = call.input as { content?: unknown; newString?: unknown; edits?: { newString?: unknown }[] } | undefined;
			if (call.toolName === "write") changed += lines(input?.content);
			if (call.toolName === "edit") changed += lines(input?.newString);
			if (call.toolName === "multi_edit") changed += (input?.edits ?? []).reduce((sum, edit) => sum + lines(edit.newString), 0);
		}
	}
	return changed >= LARGE_CHANGE_LINES;
}

/** Code was changed but the project notes were not updated. */
export function notesStale(steps: AgentStep[]): boolean {
	let changed = false;
	for (const step of steps) {
		for (const call of callsOf(step)) {
			if (call.name === "update_context" && !call.failed) return false;
			if (CHANGES.has(call.name) && !call.failed) changed = true;
		}
	}
	return changed;
}

const REDIRECT = String.raw`(?<![\d&])>{1,2}\s*(?!/dev/|/tmp/|&)[\w./~$"'-]+`;
const HEREDOC = /<<-?\s*['"]?\w+/;
const TO_FILE = new RegExp(`${REDIRECT}|\\btee\\s+(?:-a\\s+)?(?!/dev/|/tmp/)[\\w./~$"'-]+`);
const ECHO_TO_FILE = new RegExp(`^\\s*(?:echo|printf)\\b[^|;&\\n]*?${REDIRECT}`, "m");

/**
 * A shell command that writes a file by hand: a heredoc or an echo into a path. The write and
 * edit tools check the result and refuse to overwrite what was not read. Output of a command
 * sent to a log or to /tmp is not this.
 */
export function writesFileByHand(command: string) {
	return (HEREDOC.test(command) && TO_FILE.test(command)) || ECHO_TO_FILE.test(command);
}

/** Calls that wrote a file through the shell. */
export function shellWrites(steps: AgentStep[]): number {
	let count = 0;
	for (const step of steps) {
		for (const call of callsOf(step)) {
			const command = (call.input as { command?: unknown } | undefined)?.command;
			if (call.name === "bash" && typeof command === "string" && writesFileByHand(command)) count++;
		}
	}
	return count;
}

/** The model is reminded after this many such writes, and again after the second number. */
export const SHELL_WRITE_NUDGE_AT = [2, 8] as const;

/** Enough changes that the work has steps worth keeping a plan for. */
const PLAN_AFTER_CHANGES = 3;

/**
 * The work made several changes but the chat's plan was not written, or was last written before
 * the final change, so its checklist no longer says where things stand.
 */
export function planStale(steps: AgentStep[]): boolean {
	let changes = 0;
	let lastChange = -1;
	let lastPlan = -1;
	let index = 0;
	for (const step of steps) {
		for (const call of callsOf(step)) {
			index++;
			if (call.name === "write_plan" && !call.failed) lastPlan = index;
			if (CHANGES.has(call.name) && !call.failed) {
				changes++;
				lastChange = index;
			}
		}
	}
	return changes >= PLAN_AFTER_CHANGES && lastPlan < lastChange;
}

/** What a model says when it is about to act: "Let's try...", "I'll check...", "Next I will...". */
const ABOUT_TO_ACT =
	/^(?:(?:ok(?:ay)?|now|so|next|then|alright)\b[,:]?\s+)*(?:let(?:'|\u2019)?s|let me|i(?:'|\u2019)ll|i will|i(?:'|\u2019)m going to|i am going to|going to|i need to|i should|i can try|we(?:'|\u2019)ll|we can|trying)\b/i;

/**
 * The step ended the turn with words about what comes next and no tool call, as in "The site
 * returned nothing. Let's try fetching it directly." The model meant to carry on; the run would
 * otherwise end there as if it were done.
 */
export function announcedWithoutActing(step: AgentStep): boolean {
	if (step.finishReason !== "stop" || step.toolCalls.length > 0) return false;
	const text = step.text.trim();
	if (!text) return false;
	if (text.endsWith(":")) return true;
	const last = text.split(/(?<=[.!?])\s+|\n+/).at(-1) ?? "";
	return ABOUT_TO_ACT.test(last.trim().replace(/^[-*>\s]+/, ""));
}

export const NUDGES = {
	announced:
		"[Automatic note] You said what you would do next but made no tool call, so the run was about to end. Make the call now. If you are actually finished, say so plainly in a short summary.",
	plan:
		"[Automatic note] This chat's plan is out of date. Call write_plan now with the whole plan: tick the steps you finished, add what you learned or decided, and list what is left. If you never wrote one, write it from what you did. Then finish.",
	notes:
		"[Automatic note] You changed the project but did not update its shared notes. Call update_context now for what changed (status), a line for done with today's date, and any preference, convention or decision a newcomer needs. Keep it short. If the change is too small to matter, finish without it.",
	review:
		"[Automatic note] This is a large change and no one has reviewed it. Call the task tool with kind review now, fix the real problems it finds, and run the checks again. If it finds nothing, finish.",
	stuck: (call: string) =>
		`[Automatic note] You have made this same call three times in a row and it failed each time: ${call.slice(0, 300)}. Do not run it again unchanged. Step back: read the error carefully, check your assumptions, and try a different approach, or say plainly what blocks you.`,
	shell: (count: number) =>
		`[Automatic note] You have written ${count} files through bash (heredocs or echo into a path). Use the write tool to create a file and edit or multi_edit to change one: they check the syntax, refuse to overwrite a file you have not read, and show the result. Keep bash for running commands.`,
	unverified:
		"[Automatic note] You changed code but have not run a test, build, typecheck or lint since your last change. Run the checks that cover it now, and fix what they show. If this project has no way to check, say so in your summary instead.",
	failing:
		"[Automatic note] The last check you ran failed and you have not changed anything since. Fix the cause and run it again, or say plainly in your summary that it still fails and why.",
};
