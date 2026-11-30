import { describe, expect, it } from "vitest";
import { buildTree, filesToPrefetch, type TreeNode } from "./file-tree";

const outline = (nodes: TreeNode[]): string[] =>
	nodes.flatMap((node) => [`${node.path}${node.children ? "/" : ""}`, ...outline(node.children ?? [])]);

describe("buildTree", () => {
	it("nests paths, with folders first and numbers in order", () => {
		const paths = ["README.md", "src/", "src/page10.ts", "src/page2.ts", "src/lib/", "src/lib/a.ts"];
		expect(outline(buildTree(paths))).toEqual([
			"src/",
			"src/lib/",
			"src/lib/a.ts",
			"src/page2.ts",
			"src/page10.ts",
			"README.md",
		]);
	});

	it("makes parents that are not listed, and only once", () => {
		const tree = buildTree(["a/b/c.ts", "a/", "a/b/", "a/d.ts"]);
		expect(outline(tree)).toEqual(["a/", "a/b/", "a/b/c.ts", "a/d.ts"]);
		expect(tree[0]?.children?.[0]).toMatchObject({ name: "b", path: "a/b" });
	});

	it("keeps empty folders and names that mean something to JavaScript", () => {
		expect(outline(buildTree(["empty/", "__proto__/constructor"]))).toEqual([
			"__proto__/",
			"__proto__/constructor",
			"empty/",
		]);
		expect(buildTree([])).toEqual([]);
	});
});

describe("filesToPrefetch", () => {
	const tree = buildTree(["a.ts", "big.json", "src/b.ts", "src/deep/c.ts", "other/d.ts"]);
	const sizeOf = (path: string) => (path === "big.json" ? 200_000 : 10);

	it("takes only small files that are on screen, newest folders first", () => {
		expect(filesToPrefetch(tree, new Set(), sizeOf)).toEqual(["a.ts"]);
		expect(filesToPrefetch(tree, new Set(["src"]), sizeOf)).toEqual(["src/b.ts", "a.ts"]);
		// A folder inside a closed one is not on screen.
		expect(filesToPrefetch(tree, new Set(["src/deep"]), sizeOf)).toEqual(["a.ts"]);
		expect(filesToPrefetch(tree, new Set(), () => undefined)).toEqual([]);
	});

	it("takes a few files from a crowded folder", () => {
		const many = buildTree(Array.from({ length: 50 }, (_, index) => `f${index}.ts`));
		expect(filesToPrefetch(many, new Set(), () => 1)).toHaveLength(20);
	});
});
