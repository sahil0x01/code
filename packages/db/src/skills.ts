import { and, asc, count, eq, ne } from "drizzle-orm";
import type { Db } from "./index";
import { projectSkill, type SkillFile } from "./schema";

export const MAX_PROJECT_SKILLS = 20;

/** Everything about a skill except its files, which a page never needs. */
const shown = {
	id: projectSkill.id,
	name: projectSkill.name,
	description: projectSkill.description,
	repo: projectSkill.repo,
	path: projectSkill.path,
	ref: projectSkill.ref,
	commitSha: projectSkill.commitSha,
	bytes: projectSkill.bytes,
	createdAt: projectSkill.createdAt,
	updatedAt: projectSkill.updatedAt,
};

export function listProjectSkills(db: Db, projectId: string) {
	return db.select(shown).from(projectSkill).where(eq(projectSkill.projectId, projectId)).orderBy(asc(projectSkill.name));
}

export type ProjectSkill = Awaited<ReturnType<typeof listProjectSkills>>[number];

export async function getProjectSkill(db: Db, projectId: string, id: string) {
	const [row] = await db
		.select(shown)
		.from(projectSkill)
		.where(and(eq(projectSkill.projectId, projectId), eq(projectSkill.id, id)));
	return row ?? null;
}

/** What a skill is, as fetched from its repository. */
export type SkillContent = {
	name: string;
	description: string;
	repo: string;
	path: string;
	ref: string | null;
	commitSha: string;
	files: SkillFile[];
	bytes: number;
};

export type AddSkillResult = { ok: true } | { ok: false; reason: "too_many" | "name_taken" };

export function addProjectSkill(db: Db, projectId: string, skill: SkillContent) {
	return db.transaction(async (tx): Promise<AddSkillResult> => {
		const [row] = await tx.select({ n: count() }).from(projectSkill).where(eq(projectSkill.projectId, projectId));
		if ((row?.n ?? 0) >= MAX_PROJECT_SKILLS) return { ok: false, reason: "too_many" };
		const added = await tx
			.insert(projectSkill)
			.values({ projectId, ...skill })
			.onConflictDoNothing({ target: [projectSkill.projectId, projectSkill.name] })
			.returning({ id: projectSkill.id });
		return added.length > 0 ? { ok: true } : { ok: false, reason: "name_taken" };
	});
}

/**
 * Replaces a skill with what its repository has now. The name can change with it, unless
 * another skill of the project already has the new one.
 */
export function replaceProjectSkill(db: Db, projectId: string, id: string, skill: SkillContent) {
	return db.transaction(async (tx): Promise<"ok" | "name_taken" | "not_found"> => {
		const [taken] = await tx
			.select({ id: projectSkill.id })
			.from(projectSkill)
			.where(and(eq(projectSkill.projectId, projectId), eq(projectSkill.name, skill.name), ne(projectSkill.id, id)));
		if (taken) return "name_taken";
		const rows = await tx
			.update(projectSkill)
			.set({ ...skill, updatedAt: new Date() })
			.where(and(eq(projectSkill.projectId, projectId), eq(projectSkill.id, id)))
			.returning({ id: projectSkill.id });
		return rows.length > 0 ? "ok" : "not_found";
	});
}

export async function deleteProjectSkill(db: Db, projectId: string, id: string) {
	await db.delete(projectSkill).where(and(eq(projectSkill.projectId, projectId), eq(projectSkill.id, id)));
}

/** The skills a run is given, with their files. */
export function loadProjectSkillFiles(db: Db, projectId: string) {
	return db
		.select({ name: projectSkill.name, files: projectSkill.files })
		.from(projectSkill)
		.where(eq(projectSkill.projectId, projectId))
		.orderBy(asc(projectSkill.name));
}
