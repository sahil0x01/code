import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { SAFE_CONFIG } from "./workspace";

const repo = mkdtempSync(path.join(tmpdir(), "git-config-"));
execFileSync("git", ["init", "-q", repo]);
execFileSync("git", ["-C", repo, "config", "http.proxy", "http://repository.example:1"]);

afterAll(() => rmSync(repo, { recursive: true, force: true }));

/** The proxy git would use with our settings, in a shell with this environment. */
function proxy(env: Record<string, string>) {
	return execFileSync("sh", ["-c", `git ${SAFE_CONFIG} config --get http.proxy`], {
		cwd: repo,
		env: { PATH: process.env.PATH ?? "", HOME: repo, ...env },
		encoding: "utf8",
	}).trim();
}

describe("the git settings the app forces", () => {
	it("use the sandbox's proxy over one the repository asks for", () => {
		expect(proxy({ HTTPS_PROXY: "http://nf-egress:3128" })).toBe("http://nf-egress:3128");
	});

	it("use no proxy when the sandbox has none, whatever the repository asks for", () => {
		expect(proxy({})).toBe("");
	});
});
