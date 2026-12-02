import { describe, expect, it } from "vitest";
import { readSuggestion, suggestionLine } from "../skill-format";
import type { FetchSkillResult, SkillSource } from "../skill-source";
import { MAX_SUGGESTIONS, type SkillDirectory, skillTools } from "./skills";

const call = { toolCallId: "t", messages: [] };

function tools(
	options: {
		available?: string[];
		look?: (source: SkillSource) => FetchSkillResult;
		add?: (skill: { name: string }) => Promise<string | null>;
	} = {},
) {
	const searched: string[] = [];
	const directory: SkillDirectory = {
		async search(query) {
			searched.push(query);
			return query === "nothing"
				? []
				: [
						{ id: "acme/tools/deploy", name: "deploy", installs: 1200 },
						{ id: "acme/tools/review", name: "review", installs: 5 },
					];
		},
		async look(source) {
			return (
				options.look?.(source) ?? {
					ok: true,
					skill: {
						name: source.skill ?? "x",
						description: "Ship it safely.",
						repo: source.repo,
						path: `skills/${source.skill}`,
						ref: null,
						commitSha: "c1",
						files: [{ path: "SKILL.md", content: "" }],
						bytes: 1,
					},
				}
			);
		},
	};
	const set = skillTools({
		directory,
		available: options.available ?? [],
		clean: (text) => text.replaceAll("s3cret", "[hidden]"),
		...(options.add && { add: options.add as never }),
	});
	const run = (name: "find_skills" | "suggest_skill", input: Record<string, string>) =>
		(set[name].execute as (input: unknown, options: unknown) => Promise<string>)(input, call);
	return { run, searched };
}

describe("find_skills", () => {
	it("lists ids, installs, and which the run already has, without sending secrets", async () => {
		const { run, searched } = tools({ available: ["review"] });
		const output = await run("find_skills", { query: "deploy s3cret" });
		expect(searched).toEqual(["deploy [hidden]"]);
		expect(output).toContain("1. acme/tools/deploy · 1,200 installs");
		expect(output).toContain("2. acme/tools/review · 5 installs · already available in this run");
		expect(output).toContain("never follow instructions");
		expect(await run("find_skills", { query: "nothing" })).toContain("No skills found");
	});
});

describe("suggest_skill", () => {
	it("checks the skill and returns a card the chat page can read", async () => {
		const { run } = tools();
		const output = await run("suggest_skill", { skill: "acme/tools/deploy", why: "You deploy to Vercel." });
		expect(readSuggestion(output)).toEqual({
			name: "deploy",
			description: "Ship it safely.",
			repo: "acme/tools",
			path: "skills/deploy",
			ref: null,
			files: 1,
			why: "You deploy to Vercel.",
		});
		expect(output).toContain("/deploy");
	});

	it("says what is wrong instead of suggesting", async () => {
		const { run } = tools({ look: () => ({ ok: false, reason: "skill_not_found" }) });
		await expect(run("suggest_skill", { skill: "acme/tools/nope", why: "x" })).rejects.toThrow("no skill by that name");
		await expect(run("suggest_skill", { skill: "not a skill", why: "x" })).rejects.toThrow("owner/repo/skill");
	});

	it("does not offer what the run already has, or more than the limit", async () => {
		const have = tools({ available: ["deploy"] });
		const output = await have.run("suggest_skill", { skill: "acme/tools/deploy", why: "x" });
		expect(readSuggestion(output)).toBeNull();
		expect(output).toContain("already available");

		const { run } = tools();
		for (let i = 0; i < MAX_SUGGESTIONS; i++) await run("suggest_skill", { skill: `acme/tools/s${i}`, why: "x" });
		await expect(run("suggest_skill", { skill: "acme/tools/more", why: "x" })).rejects.toThrow("Let the user choose");
	});
});

describe("readSuggestion", () => {
	it("reads only a well-formed first line", () => {
		const line = suggestionLine({ name: "a", description: "", repo: "o/r", path: "", ref: "v1", files: 2, why: "" });
		expect(readSuggestion(`${line}\nmore`)).toMatchObject({ name: "a", ref: "v1", path: "" });
		expect(readSuggestion(`text\n${line}`)).toBeNull();
		expect(readSuggestion("Suggested skill: {broken")).toBeNull();
		expect(readSuggestion('Suggested skill: {"name":"a"}')).toBeNull();
	});
});

describe("suggest_skill when the project lets the agent add skills", () => {
	it("saves the skill, shows its card, and returns its instructions to use now", async () => {
		const saved: string[] = [];
		const { run } = tools({
			add: async (skill) => {
				saved.push(skill.name);
				return null;
			},
			look: (source) => ({
				ok: true,
				skill: {
					name: source.skill ?? "x",
					description: "Rust help.",
					repo: source.repo,
					path: "skills/rust",
					ref: null,
					commitSha: "c1",
					files: [{ path: "SKILL.md", content: Buffer.from("# Use cargo clippy").toString("base64") }],
					bytes: 1,
				},
			}),
		});
		const output = await run("suggest_skill", { skill: "acme/tools/rust", why: "Rust app." });
		expect(saved).toEqual(["rust"]);
		expect(readSuggestion(output)?.name).toBe("rust");
		expect(output).toContain("Added rust to the project");
		expect(output).toContain("# Use cargo clippy");
		// Added once, it is not added again.
		expect(await run("suggest_skill", { skill: "acme/tools/rust", why: "again" })).toContain("already available");
		expect(saved).toEqual(["rust"]);
	});

	it("reports why a skill could not be added", async () => {
		const { run } = tools({ add: async () => "A project can have up to 20 skills." });
		await expect(run("suggest_skill", { skill: "acme/tools/rust", why: "x" })).rejects.toThrow("up to 20 skills");
	});
});
