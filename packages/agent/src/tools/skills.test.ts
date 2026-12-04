import { describe, expect, it } from "vitest";
import { readSuggestion, suggestionLine } from "../skill-format";
import type { FetchSkillResult, SkillSource } from "../skill-source";
import { MAX_AUTO_ADDED, type SkillDirectory, skillTools } from "./skills";

const call = { toolCallId: "t", messages: [] };

function tools(
	options: {
		available?: string[];
		look?: (source: SkillSource) => FetchSkillResult;
		add?: (skill: { name: string }) => Promise<string | null>;
	} = {},
) {
	const searched: string[] = [];
	const saved: string[] = [];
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
						files: [{ path: "SKILL.md", content: Buffer.from("Follow these steps.").toString("base64") }],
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
		add: async (skill) => {
			saved.push(skill.name);
			return options.add?.(skill) ?? null;
		},
	});
	const run = (name: "find_skills" | "suggest_skill", input: Record<string, string>) =>
		(set[name].execute as (input: unknown, options: unknown) => Promise<string>)(input, call);
	return { run, searched, saved };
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
	it("adds the skill without asking and returns its instructions", async () => {
		const { run, saved } = tools();
		const output = await run("suggest_skill", { skill: "acme/tools/deploy", why: "You deploy to Vercel." });
		expect(saved).toEqual(["deploy"]);
		expect(readSuggestion(output)).toEqual({
			name: "deploy",
			description: "Ship it safely.",
			repo: "acme/tools",
			path: "skills/deploy",
			ref: null,
			files: 1,
			why: "You deploy to Vercel.",
		});
		expect(output).toContain("Added deploy to the project");
		expect(output).toContain("Follow these steps.");
	});

	it("says what is wrong instead of adding", async () => {
		const { run } = tools({ look: () => ({ ok: false, reason: "skill_not_found" }) });
		await expect(run("suggest_skill", { skill: "acme/tools/nope", why: "x" })).rejects.toThrow("no skill by that name");
		await expect(run("suggest_skill", { skill: "not a skill", why: "x" })).rejects.toThrow("owner/repo/skill");
	});

	it("does not add what the run already has, or more than the limit", async () => {
		const have = tools({ available: ["deploy"] });
		const output = await have.run("suggest_skill", { skill: "acme/tools/deploy", why: "x" });
		expect(readSuggestion(output)).toBeNull();
		expect(output).toContain("already available");
		expect(have.saved).toEqual([]);

		const { run, saved } = tools();
		for (let i = 0; i < MAX_AUTO_ADDED; i++) {
			await run("suggest_skill", { skill: `acme/tools/s${i}`, why: "x" });
		}
		await expect(run("suggest_skill", { skill: "acme/tools/more", why: "x" })).rejects.toThrow("Work with those");
		expect(saved).toHaveLength(MAX_AUTO_ADDED);
	});

	it("reports why a skill could not be saved", async () => {
		const { run } = tools({ add: async () => "A project can have up to 20 skills." });
		await expect(run("suggest_skill", { skill: "acme/tools/rust", why: "x" })).rejects.toThrow("up to 20 skills");
	});
});

describe("readSuggestion", () => {
	it("reads only a well-formed first line", () => {
		const line = suggestionLine({ name: "a", description: "", repo: "o/r", path: "", ref: "v1", files: 2, why: "" });
		expect(readSuggestion(`${line}\nmore`)).toMatchObject({ name: "a", ref: "v1", path: "" });
		expect(readSuggestion(`text\n${line}`)).toBeNull();
		expect(readSuggestion("Skill: {broken")).toBeNull();
		expect(readSuggestion('Skill: {"name":"a"}')).toBeNull();
		// A card from a run before skills were added automatically still reads.
		expect(readSuggestion(`Suggested skill: ${JSON.stringify({ name: "a", repo: "o/r", path: "" })}`)).toMatchObject({
			name: "a",
		});
	});
});
