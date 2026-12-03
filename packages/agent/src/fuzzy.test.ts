import { describe, expect, it } from "vitest";
import { ToolError } from "./errors";
import { renderOrientation } from "./orientation";
import { replaceIn } from "./tools/edit";

const file = ["function a() {", "\tif (x) {", "\t\treturn 1;", "\t}", "}", ""].join("\n");

describe("replaceIn with loose matching", () => {
	it("matches code copied with spaces instead of tabs and keeps the file's indentation", () => {
		const done = replaceIn(file, "a.ts", {
			oldString: "  if (x) {\n    return 1;\n  }",
			newString: "  if (y) {\n    return 2;\n  }",
		});
		expect(done.loose).toBe("ignoring indentation");
		expect(done.updated).toBe(["function a() {", "\tif (y) {", "\t\treturn 2;", "\t}", "}", ""].join("\n"));
	});

	it("ignores trailing whitespace", () => {
		const done = replaceIn("a = 1;  \nb = 2;\n", "a.ts", { oldString: "a = 1;\nb = 2;", newString: "a = 3;\nb = 2;" });
		expect(done.updated).toBe("a = 3;\nb = 2;\n");
	});

	it("matches typographic quotes", () => {
		const done = replaceIn('say("hi")\n', "a.ts", { oldString: "say(“hi”)", newString: 'say("yo")' });
		expect(done.updated).toBe('say("yo")\n');
	});

	it("refuses when the loose match is ambiguous", () => {
		const text = "  x = 1;\n\ty = 2;\n  x = 1;\n";
		expect(() => replaceIn(text, "a.ts", { oldString: "x = 1;", newString: "x = 2;" })).toThrow(ToolError);
	});

	it("shows the nearest lines when nothing matches", () => {
		try {
			replaceIn(file, "a.ts", { oldString: "return 99;", newString: "return 2;" });
			expect.unreachable();
		} catch (error) {
			expect((error as Error).message).toContain("not found");
		}
		try {
			replaceIn(file, "a.ts", { oldString: "if (x) { return 1 }", newString: "" });
			expect.unreachable();
		} catch (error) {
			expect((error as Error).message).toContain("if (x) {");
		}
	});

	it("still replaces an exact match exactly", () => {
		expect(replaceIn("a b\n", "a.ts", { oldString: "a b", newString: "c" }).loose).toBeUndefined();
	});
});

describe("renderOrientation", () => {
	it("summarises the workspace", () => {
		const text = renderOrientation(
			["##tree", "src/", "package.json", "##files", "12", "##manager", "pnpm-lock.yaml", "##scripts", "test: vitest run", "##git", " M a.ts", "abc123 first", "##tools", "node"].join("\n"),
			"2026-12-03",
		);
		expect(text).toContain("2026-12-03");
		expect(text).toContain("12 tracked files");
		expect(text).toContain("pnpm");
		expect(text).toContain("test: vitest run");
		expect(text).toContain("Uncommitted changes you did not make");
		expect(text).toContain("abc123 first");
	});
});
