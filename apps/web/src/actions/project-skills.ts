"use server";

import {
	addProjectSkill,
	deleteProjectSkill,
	getProjectForUser,
	getProjectSkill,
	MAX_PROJECT_SKILLS,
	replaceProjectSkill,
} from "@prefill/db";
import { errorStatus } from "@prefill/pulls";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getInstallationOctokit } from "@/lib/github-app";
import {
	type FetchSkillResult,
	fetchSkill,
	parseSkillSource,
	type SkillSource,
	skillProblem,
} from "@prefill/agent/skill-source";
import { db } from "@/server/db";
import { requireSession } from "@/server/session";

export type SkillState =
	| { status: "idle" }
	| { status: "success"; message: string }
	| { status: "error"; message: string };

const ids = z.object({ projectId: z.uuid(), skillId: z.uuid().optional() });

/** The signed-in user's project, while it is connected to GitHub. */
async function connectedProject(projectId: unknown) {
	const { user } = await requireSession();
	const id = z.uuid().safeParse(projectId);
	if (!id.success) return null;
	const project = await getProjectForUser(db, user.id, id.data);
	if (!project || project.installationId === null) return null;
	return { ...project, installationId: project.installationId };
}

async function fetchFor(installationId: number, source: SkillSource): Promise<FetchSkillResult> {
	return fetchSkill((await getInstallationOctokit(installationId)).rest, source);
}

/** Fetches a skill and saves it on the project, with the reply the form shows. */
async function save(project: { id: string; installationId: number }, source: SkillSource): Promise<SkillState> {
	try {
		const fetched = await fetchFor(project.installationId, source);
		if (!fetched.ok) return { status: "error", message: skillProblem(fetched, source.repo) };
		const added = await addProjectSkill(db, project.id, fetched.skill);
		if (!added.ok) {
			return {
				status: "error",
				message:
					added.reason === "too_many"
						? `A project can have up to ${MAX_PROJECT_SKILLS} skills.`
						: `This project already has a skill called ${fetched.skill.name}.`,
			};
		}
		revalidatePath(`/dashboard/projects/${project.id}`);
		return { status: "success", message: `Added ${fetched.skill.name}.` };
	} catch (error) {
		console.error("add skill failed", errorStatus(error) ?? error);
		return { status: "error", message: "GitHub didn't return the skill. Try again." };
	}
}

export async function addSkill(_previous: SkillState, formData: FormData): Promise<SkillState> {
	const project = await connectedProject(formData.get("projectId"));
	if (!project) return { status: "error", message: "Project not found, or it is disconnected from GitHub." };

	const source = parseSkillSource(String(formData.get("source") ?? "").slice(0, 500));
	if (!source) {
		return {
			status: "error",
			message: "Paste a skills.sh link, an npx skills add command, a GitHub link, or owner/repo/skill.",
		};
	}
	return save(project, source);
}

const suggested = z.object({
	repo: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/),
	path: z
		.string()
		.max(500)
		.refine((path) => path === "" || path.split("/").every((part) => !["", ".", ".."].includes(part))),
	ref: z.string().min(1).max(250).optional(),
	chatId: z.uuid(),
});

/**
 * Adds a skill the agent suggested in a chat, from the folder it checked. Fetched again here,
 * so what is saved is what GitHub has, whatever the page sent.
 */
export async function addSuggestedSkill(_previous: SkillState, formData: FormData): Promise<SkillState> {
	const project = await connectedProject(formData.get("projectId"));
	if (!project) return { status: "error", message: "Project not found, or it is disconnected from GitHub." };
	const input = suggested.safeParse({
		repo: formData.get("repo"),
		path: formData.get("path"),
		ref: formData.get("ref") || undefined,
		chatId: formData.get("chatId"),
	});
	if (!input.success) return { status: "error", message: "That skill can't be added." };
	const { repo, path, ref, chatId } = input.data;
	const result = await save(project, { repo, path, ...(ref && { ref }) });
	if (result.status === "success") revalidatePath(`/dashboard/chats/${chatId}`);
	return result;
}

/** Fetches the skill again from where it came from, at the commit its branch is on now. */
export async function updateSkill(_previous: SkillState, formData: FormData): Promise<SkillState> {
	const input = ids.safeParse({ projectId: formData.get("projectId"), skillId: formData.get("skillId") });
	if (!input.success || !input.data.skillId) return { status: "error", message: "Skill not found." };
	const project = await connectedProject(input.data.projectId);
	if (!project) return { status: "error", message: "Project not found, or it is disconnected from GitHub." };
	const saved = await getProjectSkill(db, project.id, input.data.skillId);
	if (!saved) return { status: "error", message: "Skill not found." };

	try {
		const fetched = await fetchFor(project.installationId, {
			repo: saved.repo,
			path: saved.path,
			...(saved.ref !== null && { ref: saved.ref }),
		});
		if (!fetched.ok) {
			const message =
				fetched.reason === "skill_not_found"
					? "The skill's folder is gone from its repository."
					: skillProblem(fetched, saved.repo);
			return { status: "error", message };
		}
		if (fetched.skill.commitSha === saved.commitSha) return { status: "success", message: "Already up to date." };
		const replaced = await replaceProjectSkill(db, project.id, saved.id, fetched.skill);
		if (replaced === "name_taken") {
			return { status: "error", message: `It is now called ${fetched.skill.name}, which another skill has.` };
		}
		revalidatePath(`/dashboard/projects/${project.id}`);
		return { status: "success", message: "Updated." };
	} catch (error) {
		console.error("update skill failed", errorStatus(error) ?? error);
		return { status: "error", message: "GitHub didn't return the skill. Try again." };
	}
}

export async function removeSkill(formData: FormData) {
	const { user } = await requireSession();
	const input = ids.safeParse({ projectId: formData.get("projectId"), skillId: formData.get("skillId") });
	if (!input.success || !input.data.skillId) return;
	const project = await getProjectForUser(db, user.id, input.data.projectId);
	if (!project) return;
	await deleteProjectSkill(db, project.id, input.data.skillId);
	revalidatePath(`/dashboard/projects/${project.id}`);
}
