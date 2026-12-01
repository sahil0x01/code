import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Sandbox } from "@prefill/sandbox";
import { afterEach, describe, expect, it } from "vitest";
import { writeAddedSkills } from "./skills";

/** A sandbox whose commands run in this machine's shell, so the real script is tested. */
function local(): Sandbox & { commands: number } {
	const sandbox = {
		id: "local",
		workdir: "/",
		commands: 0,
		async exec(command: string, options: { input?: string | Uint8Array } = {}) {
			sandbox.commands++;
			const run = spawnSync("sh", ["-c", command], { input: options.input, encoding: "utf8" });
			return { exitCode: run.status ?? 1, stdout: run.stdout, stderr: run.stderr, timedOut: false, truncated: false };
		},
		readFile: async () => new Uint8Array(),
		writeFile: async () => {},
		destroy: async () => {},
	};
	return sandbox;
}

const b64 = (text: string) => Buffer.from(text).toString("base64");
let dir = "";
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("writeAddedSkills", () => {
	it("writes every file of every skill in one command", async () => {
		dir = mkdtempSync(path.join(tmpdir(), "skills-"));
		const sandbox = local();
		const long = "x".repeat(200_000);
		await writeAddedSkills(
			sandbox,
			[
				{
					name: "deploy",
					files: [
						{ path: "SKILL.md", content: b64("---\nname: deploy\n---\n") },
						{ path: "scripts/run it.sh", content: b64(long) },
						{ path: "empty.txt", content: "" },
					],
				},
				{ name: "review", files: [{ path: "SKILL.md", content: b64("review") }] },
			],
			dir,
		);
		expect(sandbox.commands).toBe(1);
		expect(readFileSync(path.join(dir, "deploy/SKILL.md"), "utf8")).toBe("---\nname: deploy\n---\n");
		expect(readFileSync(path.join(dir, "deploy/scripts/run it.sh"), "utf8")).toBe(long);
		expect(statSync(path.join(dir, "deploy/empty.txt")).size).toBe(0);
		expect(readFileSync(path.join(dir, "review/SKILL.md"), "utf8")).toBe("review");
	});

	it("never writes outside the skill's folder", async () => {
		dir = mkdtempSync(path.join(tmpdir(), "skills-"));
		const outside = path.join(dir, "..", `escaped-${path.basename(dir)}`);
		await writeAddedSkills(
			local(),
			[
				{ name: "../x", files: [{ path: "SKILL.md", content: b64("no") }] },
				{ name: "ok", files: [{ path: `../../escaped-${path.basename(dir)}`, content: b64("no") }] },
			],
			dir,
		);
		expect(() => statSync(outside)).toThrow();
	});

	it("runs nothing when there are no skills", async () => {
		const sandbox = local();
		await writeAddedSkills(sandbox, [], "/nowhere");
		expect(sandbox.commands).toBe(0);
	});
});
