import { describe, expect, it } from "vitest";
import { fetchSkill, MAX_SKILL_FILES, parseSkillSource, type SkillClient, searchSkills } from "./skill-source";

describe("parseSkillSource", () => {
	it("reads a skills.sh page", () => {
		expect(parseSkillSource("https://skills.sh/vercel-labs/agent-skills/vercel-react-best-practices")).toEqual({
			repo: "vercel-labs/agent-skills",
			skill: "vercel-react-best-practices",
		});
		expect(parseSkillSource("skills.sh/vercel-labs/agent-skills")).toEqual({ repo: "vercel-labs/agent-skills" });
	});

	it("reads an npx skills add command", () => {
		expect(parseSkillSource("npx skills add https://github.com/vercel-labs/agent-skills --skill frontend-design")).toEqual({
			repo: "vercel-labs/agent-skills",
			skill: "frontend-design",
		});
		expect(parseSkillSource("npx skills add -y vercel-labs/skills -s find-skills -g")).toEqual({
			repo: "vercel-labs/skills",
			skill: "find-skills",
		});
		expect(parseSkillSource("npx skills add vercel-labs/agent-skills")).toEqual({ repo: "vercel-labs/agent-skills" });
	});

	it("reads GitHub links and short names", () => {
		expect(parseSkillSource("https://github.com/acme/tools/tree/main/skills/deploy")).toEqual({
			repo: "acme/tools",
			ref: "main",
			path: "skills/deploy",
		});
		expect(parseSkillSource("https://github.com/acme/tools.git")).toEqual({ repo: "acme/tools" });
		expect(parseSkillSource("acme/tools/deploy")).toEqual({ repo: "acme/tools", skill: "deploy" });
		expect(parseSkillSource("acme/tools@deploy")).toEqual({ repo: "acme/tools", skill: "deploy" });
	});

	it("refuses anything else", () => {
		expect(parseSkillSource("")).toBeNull();
		expect(parseSkillSource("deploy")).toBeNull();
		expect(parseSkillSource("https://example.com/a/b")).toBeNull();
		expect(parseSkillSource("https://skills.sh/site/uizze.sh/ui-taste")).toBeNull();
		expect(parseSkillSource("https://github.com/acme/tools/tree/main/../secrets")).toBeNull();
	});
});

const skillMd = (name: string, description = "Does a thing.") =>
	`---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`;
const b64 = (text: string) => Buffer.from(text).toString("base64");

function repo(files: Record<string, string>, options: { missing?: boolean } = {}) {
	const opened: string[] = [];
	const client: SkillClient = {
		repos: {
			async getCommit() {
				if (options.missing) throw Object.assign(new Error("Not Found"), { status: 404 });
				return { data: { sha: "c0ffee", commit: { tree: { sha: "tree1" } } } };
			},
		},
		git: {
			async getTree() {
				return {
					data: {
						tree: Object.entries(files).map(([path, text]) => ({ path, type: "blob", sha: path, size: text.length })),
					},
				};
			},
			async getBlob({ file_sha }) {
				opened.push(file_sha);
				// GitHub wraps base64 at 60 characters.
				return { data: { content: b64(files[file_sha] ?? "").replace(/(.{60})/g, "$1\n") } };
			},
		},
	};
	return { client, opened };
}

describe("fetchSkill", () => {
	it("copies the skill's folder, with paths inside it", async () => {
		const { client } = repo({
			"README.md": "hi",
			"skills/deploy/SKILL.md": skillMd("deploy"),
			"skills/deploy/scripts/run.sh": "echo run",
			"skills/other/SKILL.md": skillMd("other"),
		});
		const result = await fetchSkill(client, { repo: "acme/tools", skill: "deploy" });
		expect(result).toEqual({
			ok: true,
			skill: {
				name: "deploy",
				description: "Does a thing.",
				repo: "acme/tools",
				path: "skills/deploy",
				ref: null,
				commitSha: "c0ffee",
				files: [
					{ path: "SKILL.md", content: b64(skillMd("deploy")) },
					{ path: "scripts/run.sh", content: b64("echo run") },
				],
				bytes: skillMd("deploy").length + "echo run".length,
			},
		});
	});

	it("finds a skill named apart from its folder", async () => {
		const { client } = repo({ "skills/dep/SKILL.md": skillMd("deploy"), "skills/x/SKILL.md": skillMd("x") });
		const result = await fetchSkill(client, { repo: "acme/tools", skill: "deploy" });
		expect(result).toMatchObject({ ok: true, skill: { name: "deploy", path: "skills/dep" } });
	});

	it("takes a repository's only skill, and asks which when there are several", async () => {
		expect(await fetchSkill(repo({ "SKILL.md": skillMd("solo") }).client, { repo: "a/b" })).toMatchObject({
			ok: true,
			skill: { name: "solo", path: "" },
		});
		expect(
			await fetchSkill(repo({ "s/b/SKILL.md": skillMd("b"), "s/a/SKILL.md": skillMd("a") }).client, { repo: "a/b" }),
		).toEqual({ ok: false, reason: "choose", names: ["a", "b"] });
	});

	it("says what is wrong", async () => {
		expect(await fetchSkill(repo({}, { missing: true }).client, { repo: "a/b" })).toEqual({
			ok: false,
			reason: "repo_not_found",
		});
		expect(await fetchSkill(repo({ "x/SKILL.md": skillMd("x") }).client, { repo: "a/b", skill: "y" })).toEqual({
			ok: false,
			reason: "skill_not_found",
		});
		expect(await fetchSkill(repo({ "x/SKILL.md": "no front matter" }).client, { repo: "a/b" })).toEqual({
			ok: false,
			reason: "invalid",
		});
		expect(await fetchSkill(repo({ "x/SKILL.md": skillMd("../../etc") }).client, { repo: "a/b" })).toEqual({
			ok: false,
			reason: "bad_name",
		});
	});

	it("refuses a folder that is too big before downloading it", async () => {
		const files: Record<string, string> = { "x/SKILL.md": skillMd("x") };
		for (let i = 0; i < MAX_SKILL_FILES; i++) files[`x/f${i}.txt`] = "a";
		const { client, opened } = repo(files);
		expect(await fetchSkill(client, { repo: "a/b", path: "x" })).toEqual({ ok: false, reason: "too_large" });
		expect(opened).toEqual([]);
	});
});

describe("searchSkills", () => {
	const answer = (body: unknown, status = 200) =>
		(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

	it("lists well-formed hits, at most 10", async () => {
		const skills = [
			{ id: "affaan-m/ecc/react-testing", name: "react-testing", installs: 8856 },
			{ id: "not an id", name: "x", installs: 1 },
			{ id: "a/b/c", name: "<script>", installs: "many" },
			...Array.from({ length: 20 }, (_, i) => ({ id: `o/r/s${i}`, name: `s${i}`, installs: i })),
		];
		const hits = await searchSkills("react testing", { fetch: answer({ skills }) });
		expect(hits[0]).toEqual({ id: "affaan-m/ecc/react-testing", name: "react-testing", installs: 8856 });
		expect(hits[1]).toEqual({ id: "a/b/c", name: "script", installs: 0 });
		expect(hits).toHaveLength(10);
	});

	it("asks the open search endpoint, and fails on an error answer", async () => {
		let asked = "";
		const spy = (async (url: string) => {
			asked = url;
			return new Response(JSON.stringify({ skills: [] }));
		}) as unknown as typeof fetch;
		expect(await searchSkills("pdf tools", { fetch: spy })).toEqual([]);
		expect(asked).toBe("https://skills.sh/api/search?q=pdf+tools");
		await expect(searchSkills("pdf", { fetch: answer({}, 503) })).rejects.toThrow("503");
	});
});
