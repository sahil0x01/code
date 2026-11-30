import { describe, expect, it } from "vitest";
import type { DiffFile } from "./diff";
import { changesByPath, deletedText, folderChanges, withChangedPaths } from "./file-changes";
import { buildTree } from "./file-tree";

const file = (path: string, status: string, extra: Partial<DiffFile> = {}): DiffFile => ({
	path,
	status,
	additions: 0,
	deletions: 0,
	patch: null,
	...extra,
});

describe("changesByPath", () => {
	it("names each of GitHub's statuses, and leaves out unchanged files", () => {
		const changes = changesByPath([
			file("a", "added"),
			file("m", "modified"),
			file("t", "changed"),
			file("d", "removed"),
			file("r", "renamed", { previousPath: "old" }),
			file("c", "copied", { previousPath: "m" }),
			file("u", "unchanged"),
		]);
		expect(Object.fromEntries([...changes].map(([path, { kind }]) => [path, kind]))).toEqual({
			a: "added",
			m: "modified",
			t: "modified",
			d: "deleted",
			r: "renamed",
			c: "copied",
		});
		expect(changes.get("r")?.from).toBe("old");
	});
});

describe("withChangedPaths", () => {
	it("adds deleted files without repeating the others", () => {
		const changes = changesByPath([file("src/a.ts", "modified"), file("gone/b.ts", "removed")]);
		expect(withChangedPaths(["src/", "src/a.ts"], changes)).toEqual(["src/", "src/a.ts", "gone/b.ts"]);
	});

	it("keeps the list as it is when nothing changed", () => {
		const listed = ["a"];
		expect(withChangedPaths(listed, new Map())).toBe(listed);
	});
});

describe("folderChanges", () => {
	const marks = (listed: string[], files: DiffFile[]) => {
		const changes = changesByPath(files);
		return Object.fromEntries(folderChanges(buildTree(withChangedPaths(listed, changes)), changes));
	};

	it("marks every folder above a change as modified", () => {
		expect(marks(["a/b/c.ts", "a/b/d.ts", "a/e.ts", "other/f.ts"], [file("a/b/c.ts", "modified")])).toEqual({
			a: "modified",
			"a/b": "modified",
		});
	});

	it("marks a folder added or deleted only when all of it is", () => {
		expect(
			marks(
				["new/x.ts", "new/deep/y.ts", "mixed/z.ts", "mixed/kept.ts"],
				[
					file("new/x.ts", "added"),
					file("new/deep/y.ts", "added"),
					file("gone/a.ts", "removed"),
					file("mixed/z.ts", "added"),
				],
			),
		).toEqual({ new: "added", "new/deep": "added", gone: "deleted", mixed: "modified" });
	});

	it("shows a folder holding only a renamed file as modified", () => {
		expect(marks(["a/b.ts"], [file("a/b.ts", "renamed")])).toEqual({ a: "modified" });
	});

	it("ignores empty folders", () => {
		expect(marks(["a/empty/", "a/b.ts"], [file("a/b.ts", "added")])).toEqual({ a: "added" });
	});
});

describe("deletedText", () => {
	it("reads the removed lines back", () => {
		expect(deletedText("@@ -1,3 +0,0 @@\n-one\n-\n--two\n\\ No newline at end of file")).toBe("one\n\n-two");
	});

	it("has nothing to read without a patch", () => {
		expect(deletedText(null)).toBeNull();
	});
});
