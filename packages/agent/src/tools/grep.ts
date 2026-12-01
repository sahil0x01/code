import type { Sandbox } from "@prefill/sandbox";
import { tool } from "ai";
import { z } from "zod";
import { ToolError } from "../errors";
import { pluralize, shellQuote } from "../shell";

const MAX_MATCHES = 200;
const MAX_LINE_CHARS = 500;

/** Whether ripgrep is installed, asked once per sandbox. */
export function hasRipgrep(sandbox: Sandbox) {
	return sandbox
		.exec("command -v rg >/dev/null 2>&1 && echo yes || echo no")
		.then((result) => result.stdout.trim() === "yes");
}

export function grepTool(sandbox: Sandbox) {
	let ripgrep: Promise<boolean> | undefined;
	return tool({
		description:
			"Search file contents with a regular expression. Returns `path:line:text` for each match " +
			"(context lines, when asked for, use `path-line-text`). Skips .git, node_modules, files in " +
			".gitignore and binary files. Use `mode` files to only list the files that match and count " +
			"for a count per file. Use it to find where something is defined or used before reading " +
			"whole files. With ripgrep installed the syntax is Rust regex (\\d works), otherwise POSIX " +
			"extended (use [0-9]).",
		inputSchema: z.object({
			pattern: z.string().min(1).describe("Regular expression to search for."),
			path: z
				.string()
				.min(1)
				.optional()
				.describe("Directory or file to search. Default: the workspace."),
			include: z
				.string()
				.min(1)
				.optional()
				.describe("Only search files whose name matches this glob, for example *.ts."),
			ignoreCase: z.boolean().optional(),
			mode: z
				.enum(["matches", "files", "count"])
				.optional()
				.describe("matches (default): matching lines. files: only file names. count: matches per file."),
			context: z
				.number()
				.int()
				.min(1)
				.max(10)
				.optional()
				.describe("Lines of context to show around each match."),
			multiline: z
				.boolean()
				.optional()
				.describe("Let the pattern match across lines (. matches a newline too). Needs ripgrep."),
		}),
		async execute({ pattern, path, include, ignoreCase, mode = "matches", context, multiline }) {
			const start = path ?? ".";
			const target = shellQuote(start.startsWith("-") ? `./${start}` : start);
			ripgrep ??= hasRipgrep(sandbox);
			const useRipgrep = await ripgrep;
			if (multiline && !useRipgrep) {
				throw new ToolError("multiline search is not available in this sandbox. Search for one line of the pattern instead.");
			}

			const flags = ignoreCase ? "-i" : "";
			let command: string;
			if (useRipgrep) {
				command = [
					"rg --no-heading --color never --no-messages --hidden -g '!.git' -g '!node_modules'",
					`--max-columns ${MAX_LINE_CHARS} --max-columns-preview`,
					mode === "files" ? "-l" : mode === "count" ? "-c" : "-n -H",
					context && mode === "matches" ? `-C ${context}` : "",
					multiline ? "-U --multiline-dotall" : "",
					include ? `-g ${shellQuote(include)}` : "",
					flags,
					`-e ${shellQuote(pattern)} -- ${target}`,
				]
					.filter(Boolean)
					.join(" ");
			} else {
				// find + xargs instead of grep -r: --include and --exclude-dir are GNU-only.
				command = [
					`find ${target}`,
					"\\( -name .git -o -name node_modules \\) -prune -o",
					`-type f ${include ? `-name ${shellQuote(include)} ` : ""}-print0`,
					"| xargs -0 -r grep",
					mode === "files" ? "-lIE" : mode === "count" ? "-cIE" : "-nHIE",
					context && mode === "matches" ? `-C ${context}` : "",
					flags,
					`-e ${shellQuote(pattern)} --`,
				]
					.filter(Boolean)
					.join(" ");
			}

			const result = await sandbox.exec(command);
			let out = result.stdout;
			// grep -c lists files with no match too.
			if (mode === "count") {
				out = out
					.split("\n")
					.filter((line) => line !== "" && !/:0$/.test(line))
					.join("\n");
			}

			if (out === "") {
				const error = result.stderr.trim();
				if (error !== "") throw new ToolError(`grep failed: ${error}`);
				return "No matches.";
			}

			const lines = out.split("\n").filter((line) => line !== "");
			const shown = lines
				.slice(0, MAX_MATCHES)
				.map((line) =>
					line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)} [cut]` : line,
				);

			if (lines.length > MAX_MATCHES || result.truncated) {
				shown.push(
					`[showing the first ${pluralize(MAX_MATCHES, "line")}; there are more. Narrow the pattern, path or include.]`,
				);
			}
			return shown.join("\n");
		},
	});
}
