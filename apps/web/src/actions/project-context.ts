"use server";

import { getProjectForUser, MAX_CONTEXT_CHARS, saveProjectContext } from "@prefill/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireSession } from "@/server/session";

export type ContextState =
	| { status: "idle" }
	| { status: "success"; version: number }
	| { status: "error"; message: string }
	// Saved elsewhere since the page was opened. The newer text is offered instead of overwriting it.
	| { status: "changed"; content: string; version: number; by: "user" | "agent" };

const schema = z.object({
	projectId: z.uuid(),
	version: z.coerce.number().int().min(0),
	content: z.string(),
});

export async function saveContext(_previous: ContextState, formData: FormData): Promise<ContextState> {
	const { user } = await requireSession();
	const input = schema.safeParse({
		projectId: formData.get("projectId"),
		version: formData.get("version"),
		content: formData.get("content") ?? "",
	});
	if (!input.success) return { status: "error", message: "Something is wrong with this form. Reload the page." };

	const project = await getProjectForUser(db, user.id, input.data.projectId);
	if (!project) return { status: "error", message: "Project not found." };

	const saved = await saveProjectContext(db, project.id, input.data.content, input.data.version);
	if (saved.ok) {
		revalidatePath(`/dashboard/projects/${project.id}`);
		return { status: "success", version: saved.version };
	}
	if (saved.reason === "too_long") {
		return { status: "error", message: `The notes can be up to ${MAX_CONTEXT_CHARS.toLocaleString("en")} characters.` };
	}
	return { status: "changed", content: saved.current.content, version: saved.current.version, by: saved.current.updatedBy };
}
