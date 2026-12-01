import { createHash } from "node:crypto";
import path from "node:path/posix";
import { ToolError } from "../errors";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * What the model has seen of each file. An edit to a file it never read, or that changed
 * since, would be a guess, so it is refused and the model reads the file again.
 */
export type FileState = {
	/** The file now has this content, because it was read or the agent wrote it. */
	saw(file: string, text: string): void;
	/** Throws unless the model has seen the file as it is now. */
	assertFresh(file: string, text: string): void;
};

export function createFileState(workdir: string): FileState {
	const seen = new Map<string, string>();
	const key = (file: string) => path.resolve(workdir, file);
	return {
		saw: (file, text) => void seen.set(key(file), digest(text)),
		assertFresh(file, text) {
			const before = seen.get(key(file));
			if (before === undefined) {
				throw new ToolError(`You have not read ${file} yet. Read it first, then edit.`);
			}
			if (before !== digest(text)) {
				throw new ToolError(`${file} changed since you read it (a command or another edit changed it). Read it again, then edit.`);
			}
		},
	};
}
