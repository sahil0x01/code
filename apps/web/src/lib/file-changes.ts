import { type DiffFile, parsePatch } from "./diff";
import type { TreeNode } from "./file-tree";

export type ChangeKind = "added" | "modified" | "deleted" | "renamed" | "copied";

export type Change = {
	kind: ChangeKind;
	/** The earlier path of a renamed or copied file. */
	from?: string;
	patch: string | null;
};

// GitHub's names. `changed` is a change of type, such as a file becoming a link.
const kinds: Record<string, ChangeKind> = {
	added: "added",
	modified: "modified",
	changed: "modified",
	removed: "deleted",
	renamed: "renamed",
	copied: "copied",
};

/** What happened to each changed file, by its path now (or its last one, if deleted). */
export function changesByPath(files: DiffFile[]): Map<string, Change> {
	return new Map(
		files.flatMap(({ path, previousPath, status, patch }) => {
			const kind = kinds[status];
			return kind ? [[path, { kind, from: previousPath, patch }] as const] : [];
		}),
	);
}

/** The branch's paths, plus changed files it does not have, which are mostly deleted ones. */
export function withChangedPaths(listed: string[], changes: ReadonlyMap<string, Change>): string[] {
	if (changes.size === 0) return listed;
	const known = new Set(listed);
	return [...listed, ...[...changes.keys()].filter((path) => !known.has(path))];
}

/**
 * The mark of each folder with a change somewhere inside. It is `added` or `deleted` only
 * when that is true of every file in it, and `modified` otherwise.
 */
export function folderChanges(
	tree: TreeNode[],
	changes: ReadonlyMap<string, Change>,
): Map<string, ChangeKind> {
	const folders = new Map<string, ChangeKind>();
	if (changes.size === 0) return folders;

	/** The one kind shared by all these files: undefined if none changed, null if there are none. */
	const walk = (nodes: TreeNode[]): ChangeKind | "none" | null => {
		let shared: ChangeKind | "none" | null = null;
		for (const node of nodes) {
			let own: ChangeKind | "none" | null;
			if (node.children) {
				own = walk(node.children);
				if (own !== null && own !== "none") folders.set(node.path, own);
			} else {
				own = changes.get(node.path)?.kind ?? "none";
			}
			if (own === null) continue;
			if (shared === null) {
				// A single rename or copy does not make its folder renamed.
				shared = own === "renamed" || own === "copied" ? "modified" : own;
			} else if (shared !== own) {
				shared = "modified";
			}
		}
		return shared;
	};

	walk(tree);
	return folders;
}

/** A deleted file as it was, read back from its patch. Null when GitHub sent no patch. */
export function deletedText(patch: string | null) {
	if (patch === null) return null;
	return parsePatch(patch)
		.flatMap((hunk) => hunk.lines.flatMap((line) => (line.type === "remove" ? [line.text] : [])))
		.join("\n");
}
