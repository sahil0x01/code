import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "./prompt";

describe("system prompt", () => {
	it("tells the agent how to start a new project with containers", () => {
		expect(SYSTEM_PROMPT).toContain("# Starting a new project");
		expect(SYSTEM_PROMPT).toContain("docker-compose.yml");
		expect(SYSTEM_PROMPT).toContain(".env.example");
		expect(SYSTEM_PROMPT).toContain("docker compose down");
	});

	it("does not let a new project's files clash with the rule against extra files", () => {
		expect(SYSTEM_PROMPT).toContain("except what a new project needs");
	});

	it("asks for a design pass before building a user-facing screen", () => {
		expect(SYSTEM_PROMPT).toContain("# Design");
		expect(SYSTEM_PROMPT).toContain("kind design");
		expect(SYSTEM_PROMPT).toContain("DESIGN.md");
	});

	it("keeps the section before the care rules", () => {
		expect(SYSTEM_PROMPT.indexOf("# Starting a new project")).toBeLessThan(SYSTEM_PROMPT.indexOf("# Care"));
	});
});
