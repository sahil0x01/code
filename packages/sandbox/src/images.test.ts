import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agent37Template } from "../image/agent37.mjs";

const imageDir = new URL("../image", import.meta.url).pathname;
const read = (path: string) => readFileSync(`${imageDir}/${path}`, "utf8");

describe("sandbox images", () => {
	it("add the same toolchains and Docker to both Agent37 templates, before the user is set", () => {
		const toolchains = read("toolchains.dockerfile");
		for (const kind of ["plain", "browser"] as const) {
			const { dockerfile } = agent37Template(imageDir, kind);
			expect(dockerfile).toContain(toolchains);
			expect(dockerfile.indexOf(toolchains)).toBeLessThan(dockerfile.indexOf("USER node"));
		}
	});

	it("keep the local Docker images free of them", () => {
		for (const file of ["Dockerfile", "recording/Dockerfile"]) {
			expect(read(file)).not.toContain("docker-ce");
			expect(read(file)).not.toContain("rustup");
		}
	});

	it("name a template after its contents", () => {
		expect(agent37Template(imageDir, "plain").name).toMatch(/^prefill-sandbox-[0-9a-f]{12}$/);
		expect(agent37Template(imageDir, "browser").name).toMatch(/^prefill-recording-[0-9a-f]{12}$/);
	});
});
