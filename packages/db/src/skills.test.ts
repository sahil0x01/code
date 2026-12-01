import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import {
	addProjectSkill,
	deleteProjectSkill,
	exportAccountData,
	getProjectSkill,
	listProjectSkills,
	loadProjectSkillFiles,
	MAX_PROJECT_SKILLS,
	replaceProjectSkill,
	type SkillContent,
} from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

const skill = (name: string, commitSha = "c1"): SkillContent => ({
	name,
	description: `The ${name} skill.`,
	repo: "acme/tools",
	path: `skills/${name}`,
	ref: null,
	commitSha,
	files: [{ path: "SKILL.md", content: Buffer.from(name).toString("base64") }],
	bytes: name.length,
});

async function project() {
	const userId = await fixtures.user();
	return { userId, projectId: await fixtures.project(userId) };
}

describe("project skills", () => {
	it("adds, lists without files, and gives runs the files", async () => {
		const { projectId } = await project();
		expect(await addProjectSkill(db, projectId, skill("review"))).toEqual({ ok: true });
		expect(await addProjectSkill(db, projectId, skill("deploy"))).toEqual({ ok: true });

		const listed = await listProjectSkills(db, projectId);
		expect(listed.map((row) => row.name)).toEqual(["deploy", "review"]);
		expect(listed[0]).not.toHaveProperty("files");
		expect(await loadProjectSkillFiles(db, projectId)).toEqual([
			{ name: "deploy", files: skill("deploy").files },
			{ name: "review", files: skill("review").files },
		]);
	});

	it("refuses a second skill of a name, and more than the limit", async () => {
		const { projectId } = await project();
		await addProjectSkill(db, projectId, skill("deploy"));
		expect(await addProjectSkill(db, projectId, skill("deploy", "c2"))).toEqual({ ok: false, reason: "name_taken" });
		for (let i = 1; i < MAX_PROJECT_SKILLS; i++) await addProjectSkill(db, projectId, skill(`s${i}`));
		expect(await addProjectSkill(db, projectId, skill("extra"))).toEqual({ ok: false, reason: "too_many" });
	});

	it("updates in place, unless the new name is another skill's", async () => {
		const { projectId } = await project();
		await addProjectSkill(db, projectId, skill("deploy"));
		await addProjectSkill(db, projectId, skill("review"));
		const [deploy] = await listProjectSkills(db, projectId);
		if (!deploy) throw new Error("missing");

		expect(await replaceProjectSkill(db, projectId, deploy.id, skill("deploy", "c2"))).toBe("ok");
		expect(await getProjectSkill(db, projectId, deploy.id)).toMatchObject({ commitSha: "c2" });
		expect(await replaceProjectSkill(db, projectId, deploy.id, skill("review", "c3"))).toBe("name_taken");
	});

	it("keeps each project's skills to itself", async () => {
		const mine = await project();
		const theirs = await project();
		await addProjectSkill(db, mine.projectId, skill("deploy"));
		const [deploy] = await listProjectSkills(db, mine.projectId);
		if (!deploy) throw new Error("missing");

		expect(await getProjectSkill(db, theirs.projectId, deploy.id)).toBeNull();
		expect(await replaceProjectSkill(db, theirs.projectId, deploy.id, skill("x"))).toBe("not_found");
		await deleteProjectSkill(db, theirs.projectId, deploy.id);
		expect(await listProjectSkills(db, mine.projectId)).toHaveLength(1);

		await deleteProjectSkill(db, mine.projectId, deploy.id);
		expect(await listProjectSkills(db, mine.projectId)).toEqual([]);
	});

	it("is in the account export", async () => {
		const { userId, projectId } = await project();
		await addProjectSkill(db, projectId, skill("deploy"));
		const data = await exportAccountData(db, userId);
		expect(data?.skills).toEqual([expect.objectContaining({ projectId, name: "deploy", repo: "acme/tools" })]);
	});
});
