import type { Sandbox } from "@prefill/sandbox";
import { describe, expect, it } from "vitest";
import { DESIGN_FILE, DESIGN_HELPER_ROLE, readProjectDesign } from "./design";

function sandbox(stdout: string, exitCode = 0): Sandbox {
	return {
		id: "fake",
		workdir: "/w",
		async exec() {
			return { stdout, stderr: "", exitCode, timedOut: false, truncated: false };
		},
		readFile: async () => new Uint8Array(),
		writeFile: async () => {},
		destroy: async () => {},
	};
}

describe("readProjectDesign", () => {
	it("reads the root DESIGN.md", async () => {
		expect(await readProjectDesign(sandbox("# Design\nUse blue.\n"))).toBe("# Design\nUse blue.");
		expect(await readProjectDesign(sandbox(""))).toBeNull();
		expect(await readProjectDesign(sandbox("", 1))).toBeNull();
	});

	it("cuts a huge file and says where the rest is", async () => {
		const text = await readProjectDesign(sandbox("x".repeat(21_000)));
		expect(text?.length).toBeLessThan(20_100);
		expect(text).toContain(`[cut: read ${DESIGN_FILE} for the rest]`);
	});
});

describe("design helper", () => {
	it("asks for a concrete brief that follows the project's system", () => {
		expect(DESIGN_HELPER_ROLE).toContain("DESIGN.md");
		expect(DESIGN_HELPER_ROLE).toContain("## Tokens");
		expect(DESIGN_HELPER_ROLE).toContain("## Components and states");
		expect(DESIGN_HELPER_ROLE).toContain("## Accessibility and motion");
		expect(DESIGN_HELPER_ROLE).toContain("Do not write or change code");
	});
});
