import { MAX_OUTPUT_BYTES, type Sandbox } from "@prefill/sandbox";
import { tool } from "ai";
import { z } from "zod";
import { headAndTail } from "../shell";

const DEFAULT_TIMEOUT_SECONDS = 120;
const MAX_TIMEOUT_SECONDS = 600;
// The end of a log (the failing test) matters most, so the tail gets two thirds.
const MAX_OUTPUT_CHARS = 30_000;
const CWD_MARKER = "__PREFILL_CWD__";

/** Runs the command, then reports the folder it ended in, so the next call can start there. */
function wrap(command: string) {
	return `{\n${command}\n}\n__prefill_rc=$?\nprintf '\\n${CWD_MARKER}%s\\n' "$PWD"\nexit $__prefill_rc`;
}

/** Splits the folder report from the output. The newline before the marker was added by wrap. */
function unwrap(stdout: string) {
	const at = stdout.lastIndexOf(`\n${CWD_MARKER}`);
	if (at === -1) return { output: stdout, cwd: undefined };
	const cwd = stdout.slice(at + 1 + CWD_MARKER.length).trim();
	return { output: stdout.slice(0, at), cwd: cwd || undefined };
}

/** Passes on output as it comes, without the folder report that ends every command. */
function withoutReport(pass: (text: string) => void) {
	let held = "";
	let ended = false;
	return (text: string) => {
		if (ended) return;
		held += text;
		const at = held.indexOf(`\n${CWD_MARKER}`);
		if (at !== -1) {
			ended = true;
			if (at > 0) pass(held.slice(0, at));
			return;
		}
		// The start of the marker may arrive in one piece and the rest in the next.
		const marker = `\n${CWD_MARKER}`;
		let keep = 0;
		for (let size = Math.min(marker.length - 1, held.length); size > 0; size--) {
			if (held.endsWith(marker.slice(0, size))) {
				keep = size;
				break;
			}
		}
		const out = held.slice(0, held.length - keep);
		held = held.slice(held.length - keep);
		if (out) pass(out);
	};
}

export function bashTool(sandbox: Sandbox, env?: Record<string, string>, onOutput?: (text: string) => void) {
	// The folder the last command ended in. Exported variables and functions do not carry over.
	let cwd: string | undefined;
	return tool({
		description:
			"Run a shell command in the workspace and return its output and exit code. " +
			"Use it to install dependencies, run tests and builds, and use git. The working " +
			"directory carries over from one call to the next, but exported variables do not: " +
			"set them in the command or chain with &&. Do the whole job of one step in one call: " +
			"chain related commands (a && b && c) and print what you need to see, instead of one " +
			"call per command. Commands must not wait for input and " +
			"must finish: for a server, a watcher or anything long-running use bash_start. " +
			"Prefer the read, edit, grep, glob and list tools for working with files.",
		inputSchema: z.object({
			command: z.string().min(1).describe("The shell command to run."),
			cwd: z.string().min(1).optional().describe("Directory to run in. Default: where the last command ended."),
			timeoutSeconds: z
				.number()
				.int()
				.min(1)
				.max(MAX_TIMEOUT_SECONDS)
				.optional()
				.describe(`Default ${DEFAULT_TIMEOUT_SECONDS}, at most ${MAX_TIMEOUT_SECONDS}.`),
		}),
		async execute({ command, cwd: requested, timeoutSeconds }, { abortSignal }) {
			const seconds = timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
			const result = await sandbox.exec(wrap(command), {
				cwd: requested ?? cwd,
				env,
				timeoutMs: seconds * 1000,
				signal: abortSignal,
				onOutput: onOutput && withoutReport(onOutput),
			});

			const split = unwrap(result.stdout);
			// A folder given for one call applies to that call only.
			if (split.cwd && !requested) cwd = split.cwd;
			let output = split.output;
			if (result.stderr !== "") {
				output += `${output !== "" && !output.endsWith("\n") ? "\n" : ""}[stderr]\n${result.stderr}`;
			}
			output = headAndTail(output, MAX_OUTPUT_CHARS);

			const notes: string[] = [];
			if (result.truncated) {
				notes.push(`[output was larger than ${MAX_OUTPUT_BYTES} bytes and was cut]`);
			}
			if (result.timedOut) {
				// The folder is unknown after a kill, so the next call starts from where this one did.
				notes.push(
					`[timed out after ${seconds}s: every process in the sandbox was killed, background ones included. Use bash_start for anything that runs this long.]`,
				);
			} else if (result.exitCode !== 0) {
				notes.push(`[exit code: ${result.exitCode}]`);
			}

			if (output === "" && notes.length === 0) return "(no output)";
			return [output, ...notes].filter((part) => part !== "").join("\n");
		},
	});
}
