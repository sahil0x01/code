"use server";

import {
	getInstallationForUser,
	listInstallations,
	upsertProjects,
} from "@nullfuse/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { installationDetails } from "@/lib/github-app";
import { canCreateRepos, createRepoError, newRepoSchema } from "@/lib/new-repo";
import { db } from "@/server/db";
import {
	createInstallationRepo,
	listInstallationRepos,
	type InstallationRepo,
} from "@/server/github-repos";
import { requireSession } from "@/server/session";

export type ImportState =
	| { status: "idle" }
	| { status: "error"; message: string };

const inputSchema = z.object({
	installationId: z.coerce.number().int().positive(),
	repoIds: z.array(z.coerce.number().int().positive()).min(1).max(100),
});

export async function importProjects(
	_previous: ImportState,
	formData: FormData,
): Promise<ImportState> {
	const { user } = await requireSession();

	const input = inputSchema.safeParse({
		installationId: formData.get("installationId"),
		repoIds: formData.getAll("repoId"),
	});
	if (!input.success) {
		return { status: "error", message: "Pick at least one repository." };
	}

	const owned = await getInstallationForUser(
		db,
		user.id,
		input.data.installationId,
	);
	if (!owned) {
		return {
			status: "error",
			message: "That GitHub account is not connected.",
		};
	}

	try {
		const available = await listInstallationRepos(owned.id);
		const wanted = new Set(input.data.repoIds);
		const chosen = available.filter((repo) => wanted.has(repo.id));

		if (chosen.length === 0) {
			return {
				status: "error",
				message: "Those repositories are not available to the app.",
			};
		}

		await upsertProjects(
			db,
			user.id,
			owned.id,
			chosen.map((repo) => ({
				githubRepoId: repo.id,
				fullName: repo.fullName,
				defaultBranch: repo.defaultBranch,
				isPrivate: repo.isPrivate,
			})),
		);
	} catch (error) {
		console.error("import projects failed", error);
		return { status: "error", message: "Something went wrong. Try again." };
	}

	revalidatePath("/dashboard/projects");
	redirect("/dashboard/projects");
}

export type CreateState =
	| { status: "idle" }
	| { status: "error"; message: string }
	// The repository exists on GitHub but is not a project yet.
	| { status: "created"; fullName: string; settingsUrl: string };

export async function createProject(
	_previous: CreateState,
	formData: FormData,
): Promise<CreateState> {
	const { user } = await requireSession();

	const input = newRepoSchema.safeParse({
		installationId: formData.get("installationId"),
		name: formData.get("name"),
		description: formData.get("description"),
		visibility: formData.get("visibility"),
	});
	if (!input.success) {
		return { status: "error", message: input.error.issues[0].message };
	}
	const { installationId, name, description, visibility } = input.data;

	const installations = await listInstallations(db, user.id);
	const owned = installations.find((i) => i.id === installationId);
	if (!owned || owned.suspendedAt) {
		return {
			status: "error",
			message: "That GitHub account is not connected.",
		};
	}

	let settingsUrl: string;
	let repo: InstallationRepo;
	try {
		const details = await installationDetails(owned.id);
		if (!canCreateRepos(details.permissions)) {
			return {
				status: "error",
				message: `The app is not allowed to create repositories on ${owned.accountLogin}.`,
			};
		}
		settingsUrl = details.settingsUrl;
		repo = await createInstallationRepo(
			{ installationId: owned.id, login: owned.accountLogin, type: owned.accountType },
			{ name, description, isPrivate: visibility === "private" },
		);
	} catch (error) {
		console.error("create repository failed", error);
		return {
			status: "error",
			message: createRepoError(error, owned.accountLogin, name),
		};
	}

	let projectId: string;
	try {
		// An installation limited to selected repositories may not include the new one.
		const visible = await listInstallationRepos(owned.id);
		if (!visible.some((r) => r.id === repo.id)) {
			return { status: "created", fullName: repo.fullName, settingsUrl };
		}
		const [project] = await upsertProjects(db, user.id, owned.id, [
			{
				githubRepoId: repo.id,
				fullName: repo.fullName,
				defaultBranch: repo.defaultBranch,
				isPrivate: repo.isPrivate,
			},
		]);
		projectId = project.id;
	} catch (error) {
		console.error("adding created repository failed", error);
		return { status: "created", fullName: repo.fullName, settingsUrl };
	}

	revalidatePath("/dashboard/projects");
	redirect(`/dashboard/chats/new?project=${projectId}`);
}
