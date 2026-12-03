import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../image/${path}`, import.meta.url), "utf8");
const section = (text: string) => /# --- toolchains[\s\S]*?# --- end toolchains ---/.exec(text)?.[0];

describe("sandbox images", () => {
	it("carry the same language toolchains", () => {
		const work = section(read("Dockerfile"));
		expect(work).toBeDefined();
		expect(section(read("recording/Dockerfile"))).toBe(work);
	});
});
