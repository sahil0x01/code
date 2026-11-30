/** A file, or a folder when it has `children`. */
export type TreeNode = { name: string; path: string; children?: TreeNode[] };

function compare(a: TreeNode, b: TreeNode) {
	if (!a.children !== !b.children) return a.children ? -1 : 1;
	return a.name.localeCompare(b.name, "en", { numeric: true });
}

/**
 * Nests a flat list of paths, folders first. Folders end with `/`, and a parent that is
 * not listed itself is still made.
 */
export function buildTree(paths: string[]): TreeNode[] {
	const root: TreeNode[] = [];
	const folders = new Map<string, TreeNode[]>([["", root]]);

	const folder = (path: string): TreeNode[] => {
		const known = folders.get(path);
		if (known) return known;
		const slash = path.lastIndexOf("/");
		const children: TreeNode[] = [];
		folder(path.slice(0, Math.max(slash, 0))).push({ name: path.slice(slash + 1), path, children });
		folders.set(path, children);
		return children;
	};

	for (const path of paths) {
		if (path.endsWith("/")) {
			folder(path.slice(0, -1));
			continue;
		}
		const slash = path.lastIndexOf("/");
		folder(path.slice(0, Math.max(slash, 0))).push({ name: path.slice(slash + 1), path });
	}
	for (const children of folders.values()) children.sort(compare);
	return root;
}

// Fetching ahead costs a GitHub request per file, so only small files, and a few per folder.
const AHEAD_PER_FOLDER = 20;
const AHEAD_MAX_BYTES = 100_000;

/** The files worth fetching before anyone asks: the small ones that are on screen. */
export function filesToPrefetch(
	nodes: TreeNode[],
	open: ReadonlySet<string>,
	sizeOf: (path: string) => number | undefined,
): string[] {
	const here = nodes
		.filter((node) => !node.children && (sizeOf(node.path) ?? Infinity) <= AHEAD_MAX_BYTES)
		.slice(0, AHEAD_PER_FOLDER)
		.map((node) => node.path);
	// Open folders come first, as the one just opened is likely to be read next.
	const inside = nodes.flatMap((node) =>
		node.children && open.has(node.path) ? filesToPrefetch(node.children, open, sizeOf) : [],
	);
	return [...inside, ...here];
}
