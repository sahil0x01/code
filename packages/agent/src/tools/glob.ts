import type { Sandbox } from "@prefill/sandbox";
import { tool } from "ai";
import { z } from "zod";
import { ToolError } from "../errors";
import { shellQuote } from "../shell";
import { hasRipgrep } from "./grep";

const MAX_FILES = 300;

/** Finds files by name, newest first where the sandbox can tell. */
export function globTool(sandbox: Sandbox) {
	let ripgrep: Promise<boolean> | undefined;
	return tool({
		description:
			"Find files by name pattern, for example `**/*.test.ts`, `src/**/index.ts` or `*.md`. " +
			"Returns paths relative to the workspace, one per line. Skips .git, node_modules and " +
			"files in .gitignore. Use it to find a file when you know part of its name; use grep " +
			"to search inside files and list to see one folder.",
		inputSchema: z.object({
			pattern: z.string().min(1).describe("Glob pattern. ** matches any number of folders."),
			path: z.string().min(1).optional().describe("Folder to search in. Default: the workspace."),
		}),
		async execute({ pattern, path }) {
			const start = path ?? ".";
			ripgrep ??= hasRipgrep(sandbox);
			let command: string;
			if (await ripgrep) {
				command = `cd -- ${shellQuote(start)} && rg --files --hidden --color never --no-messages -g '!.git' -g '!node_modules' -g ${shellQuote(pattern)} | LC_ALL=C sort | head -n ${MAX_FILES + 1}`;
			} else {
				// find has no **: a pattern with a slash matches against the whole path.
				const test = pattern.includes("/")
					? `-path ${shellQuote(`./${pattern.replace(/^\.?\//, "").replace(/\*\*\//g, "*")}`)}`
					: `-name ${shellQuote(pattern)}`;
				command = `cd -- ${shellQuote(start)} && find . \\( -name .git -o -name node_modules \\) -prune -o -type f ${test} -print | sed 's|^\\./||' | LC_ALL=C sort | head -n ${MAX_FILES + 1}`;
			}
			const result = await sandbox.exec(command);
			if (result.exitCode !== 0 && result.stdout === "") {
				throw new ToolError(`glob failed: ${result.stderr.trim() || `${start} is not a folder`}`);
			}
			const files = result.stdout.split("\n").filter(Boolean);
			if (files.length === 0) return "No files match.";
			const shown = files.slice(0, MAX_FILES);
			if (files.length > MAX_FILES) shown.push(`[more than ${MAX_FILES} files; use a narrower pattern or path]`);
			return shown.join("\n");
		},
	});
}
