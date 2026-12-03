import { MAX_OUTPUT_BYTES, readText, type Sandbox } from "@prefill/sandbox";
import { tool } from "ai";
import { z } from "zod";
import { ToolError } from "../errors";
import { type Diagnose, noDiagnostics } from "./diagnostics";
import { createFileLock, type FileLock } from "./file-lock";
import type { FileState } from "./file-state";
import { pluralize, probePath } from "../shell";
import { locateLoosely, nearestLines, reindent } from "./fuzzy";

const CONTEXT_LINES = 3;

export type Replacement = { oldString: string; newString: string; replaceAll?: boolean };

/** One replacement on a text. Throws a ToolError the model can act on. */
export function replaceIn(text: string, path: string, edit: Replacement, label = "") {
	const { oldString, newString, replaceAll } = edit;
	if (oldString === newString) {
		throw new ToolError(`${label}oldString and newString are identical, so nothing would change.`);
	}
	const count = text.split(oldString).length - 1;
	if (count === 0) {
		// Wrong indentation or typographic quotes: use the one place that matches loosely.
		const loose = replaceAll ? undefined : locateLoosely(text, oldString);
		if (loose) {
			const span = text.slice(loose.start, loose.end);
			const replacement = reindent(span, oldString, newString);
			return {
				updated: text.slice(0, loose.start) + replacement + text.slice(loose.end),
				at: loose.start,
				count: 1,
				loose: loose.how,
			};
		}
		const near = nearestLines(text, oldString);
		throw new ToolError(
			`${label}oldString was not found in ${path}. It must match exactly, including ` +
				"whitespace and indentation. " +
				(near
					? `The nearest lines in the file are:\n${near}\nCopy from these, or read the file again.`
					: "Use the read tool to see the current content."),
		);
	}
	if (count > 1 && !replaceAll) {
		throw new ToolError(
			`${label}oldString appears ${count} times in ${path}. Add surrounding lines to make it ` +
				"unique, or set replaceAll to true to change every occurrence.",
		);
	}
	// Not String.replace: it would read `$&` or `$1` in newString as patterns.
	const at = text.indexOf(oldString);
	const updated = replaceAll
		? text.split(oldString).join(newString)
		: text.slice(0, at) + newString + text.slice(at + oldString.length);
	return { updated, at, count: replaceAll ? count : 1, loose: undefined as string | undefined };
}

function snippetAround(updated: string, at: number, changed: string) {
	const firstLine = updated.slice(0, at).split("\n").length;
	const changedLines = changed.split("\n").length;
	const rows = updated.split("\n");
	const from = Math.max(1, firstLine - CONTEXT_LINES);
	const to = Math.min(rows.length, firstLine + changedLines - 1 + CONTEXT_LINES);
	return rows
		.slice(from - 1, to)
		.map((row, index) => `${String(from + index).padStart(6)}\t${row}`)
		.join("\n");
}

async function loadFile(sandbox: Sandbox, path: string, state?: FileState) {
	const info = await probePath(sandbox, path);
	if (info.kind === "missing") {
		throw new ToolError(`File not found: ${path}. Use the write tool to create it.`);
	}
	if (info.kind !== "file") throw new ToolError(`${path} is not a regular file.`);
	if (info.size > MAX_OUTPUT_BYTES) {
		throw new ToolError(`${path} is too large to edit with this tool (${info.size} bytes).`);
	}
	const text = await readText(sandbox, path);
	state?.assertFresh(path, text);
	return text;
}

export function editTool(
	sandbox: Sandbox,
	lock: FileLock = createFileLock(sandbox.workdir),
	state?: FileState,
	diagnose: Diagnose = noDiagnostics,
) {
	return tool({
		description:
			"Replace text in an existing file. `oldString` must match the file exactly, " +
			"including whitespace and indentation, and must appear only once unless " +
			"`replaceAll` is true. Include a few surrounding lines in `oldString` to make " +
			"it unique. Read the file first so you copy the text exactly: an edit to a file you have " +
			"not read, or that changed since, is refused. Call it several " +
			"times in one reply when you have several changes to different files, and use " +
			"multi_edit for several changes to one file.",
		inputSchema: z.object({
			path: z.string().min(1).describe("File path, relative to the workspace or absolute."),
			oldString: z.string().min(1).describe("The exact text to replace."),
			newString: z.string().describe("The text to put in its place. May be empty to delete."),
			replaceAll: z
				.boolean()
				.optional()
				.describe("Replace every occurrence instead of requiring exactly one."),
		}),
		execute: ({ path, oldString, newString, replaceAll }) =>
			lock(path, async () => {
				if (oldString === newString) {
					throw new ToolError("oldString and newString are identical, so nothing would change.");
				}
				const text = await loadFile(sandbox, path, state);
				const { updated, at, count, loose } = replaceIn(text, path, { oldString, newString, replaceAll });
				await sandbox.writeFile(path, updated);
				state?.saw(path, updated);

				const note = await diagnose(path);
				const how = loose ? ` (matched ${loose}; check the result below)` : "";
				return `Edited ${path}: replaced ${pluralize(count, "occurrence")}${how}.\n${snippetAround(updated, at, newString)}${note}`;
			}),
	});
}

export function multiEditTool(
	sandbox: Sandbox,
	lock: FileLock = createFileLock(sandbox.workdir),
	state?: FileState,
	diagnose: Diagnose = noDiagnostics,
) {
	return tool({
		description:
			"Make several replacements in one existing file in one call. They are applied in order, " +
			"each to the result of the one before, and either all are applied or none is. Each has " +
			"the same rules as edit. Use it instead of several edit calls to the same file.",
		inputSchema: z.object({
			path: z.string().min(1).describe("File path, relative to the workspace or absolute."),
			edits: z
				.array(
					z.object({
						oldString: z.string().min(1),
						newString: z.string(),
						replaceAll: z.boolean().optional(),
					}),
				)
				.min(1)
				.max(50),
		}),
		execute: ({ path, edits }) =>
			lock(path, async () => {
				let text = await loadFile(sandbox, path, state);
				let total = 0;
				let lastAt = 0;
				let lastNew = "";
				let looseHow: string | undefined;
				for (const [index, edit] of edits.entries()) {
					const done = replaceIn(text, path, edit, `Edit ${index + 1} of ${edits.length}: `);
					text = done.updated;
					total += done.count;
					lastAt = done.at;
					lastNew = edit.newString;
					looseHow ??= done.loose;
				}
				await sandbox.writeFile(path, text);
				state?.saw(path, text);

				const note = await diagnose(path);
				return `Edited ${path}: ${pluralize(edits.length, "edit")}, ${pluralize(total, "occurrence")} replaced${looseHow ? ` (one matched ${looseHow})` : ""}. Last change:\n${snippetAround(text, lastAt, lastNew)}${note}`;
			}),
	});
}
