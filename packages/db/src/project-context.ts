import { eq, sql } from "drizzle-orm";
import { type ContextSection, MAX_CONTEXT_CHARS, writeSection } from "./context-format";
import type { Db } from "./index";
import { projectContext } from "./schema";

export type ProjectContext = { content: string; version: number; updatedBy: "user" | "agent"; updatedAt: Date | null };

const empty: ProjectContext = { content: "", version: 0, updatedBy: "user", updatedAt: null };

export async function getProjectContext(db: Db, projectId: string): Promise<ProjectContext> {
	const [row] = await db
		.select({
			content: projectContext.content,
			version: projectContext.version,
			updatedBy: projectContext.updatedBy,
			updatedAt: projectContext.updatedAt,
		})
		.from(projectContext)
		.where(eq(projectContext.projectId, projectId));
	return row ? { ...row, updatedBy: row.updatedBy === "agent" ? "agent" : "user" } : empty;
}

export type SaveContextResult =
	| { ok: true; version: number }
	| { ok: false; reason: "too_long" }
	// Someone else (or an agent) saved since the page was opened.
	| { ok: false; reason: "changed"; current: ProjectContext };

/** The user's edit of the whole document. Refused when it changed since they opened it. */
export async function saveProjectContext(db: Db, projectId: string, content: string, expectedVersion: number): Promise<SaveContextResult> {
	const text = content.replaceAll("\r\n", "\n").trim();
	if (text.length > MAX_CONTEXT_CHARS) return { ok: false, reason: "too_long" };
	const body = text === "" ? "" : `${text}\n`;
	return db.transaction(async (tx) => {
		// Created empty first, so the row exists to be locked.
		await tx.insert(projectContext).values({ projectId }).onConflictDoNothing();
		const [row] = await tx.select().from(projectContext).where(eq(projectContext.projectId, projectId)).for("update");
		if (!row) throw new Error("project context row missing");
		if (row.version !== expectedVersion && !(row.version === 1 && expectedVersion === 0 && row.content === "")) {
			return { ok: false, reason: "changed", current: { content: row.content, version: row.version, updatedBy: row.updatedBy === "agent" ? "agent" : "user", updatedAt: row.updatedAt } };
		}
		const [saved] = await tx
			.update(projectContext)
			.set({ content: body, version: sql`${projectContext.version} + 1`, updatedBy: "user", updatedAt: new Date() })
			.where(eq(projectContext.projectId, projectId))
			.returning({ version: projectContext.version });
		return { ok: true, version: saved?.version ?? row.version + 1 };
	});
}

export type UpdateSectionResult = { ok: true; content: string } | { ok: false; reason: "too_long" };

/**
 * An agent's change to one section. It is applied to the latest document under a lock, so
 * chats that run at the same time each keep the other's work.
 */
export function updateContextSection(
	db: Db,
	projectId: string,
	section: ContextSection,
	text: string,
	mode: "replace" | "append",
): Promise<UpdateSectionResult> {
	return db.transaction(async (tx): Promise<UpdateSectionResult> => {
		await tx.insert(projectContext).values({ projectId }).onConflictDoNothing();
		const [row] = await tx.select().from(projectContext).where(eq(projectContext.projectId, projectId)).for("update");
		const next = writeSection(row?.content ?? "", section, text, mode);
		if (next.length > MAX_CONTEXT_CHARS) return { ok: false, reason: "too_long" };
		await tx
			.update(projectContext)
			.set({ content: next, version: sql`${projectContext.version} + 1`, updatedBy: "agent", updatedAt: new Date() })
			.where(eq(projectContext.projectId, projectId));
		return { ok: true, content: next };
	});
}
