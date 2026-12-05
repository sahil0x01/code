import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "./index";
import {
	type BrowserCommandKind,
	type BrowserCommandPayload,
	browserCommand,
	type BrowserController,
	browserSession,
	type BrowserSessionStatus,
} from "./schema";

export type BrowserSessionRow = typeof browserSession.$inferSelect;
export type BrowserCommandRow = typeof browserCommand.$inferSelect;

export function createBrowserSession(
	db: Db,
	input: { chatId: string; runId: string; userId: string; url?: string },
) {
	return db
		.insert(browserSession)
		.values(input)
		.returning()
		.then((rows) => rows[0] as BrowserSessionRow);
}

export function getBrowserSession(db: Db, id: string) {
	return db
		.select()
		.from(browserSession)
		.where(eq(browserSession.id, id))
		.limit(1)
		.then((rows) => rows[0] ?? null);
}

/** The newest session for a chat, live or finished, for the chat page. */
export function getLatestBrowserSession(db: Db, userId: string, chatId: string) {
	return db
		.select()
		.from(browserSession)
		.where(and(eq(browserSession.userId, userId), eq(browserSession.chatId, chatId)))
		.orderBy(desc(browserSession.createdAt))
		.limit(1)
		.then((rows) => rows[0] ?? null);
}

/** A session the worker can still drive. */
export function getActiveBrowserSession(db: Db, userId: string, chatId: string) {
	return db
		.select()
		.from(browserSession)
		.where(
			and(
				eq(browserSession.userId, userId),
				eq(browserSession.chatId, chatId),
				inArray(browserSession.status, ["starting", "live"]),
			),
		)
		.orderBy(desc(browserSession.createdAt))
		.limit(1)
		.then((rows) => rows[0] ?? null);
}

export async function setBrowserSessionStatus(
	db: Db,
	id: string,
	status: BrowserSessionStatus,
	extra: { url?: string; error?: string | null } = {},
) {
	const now = new Date();
	const [row] = await db
		.update(browserSession)
		.set({
			status,
			...(extra.url === undefined ? {} : { url: extra.url }),
			...(extra.error === undefined ? {} : { error: extra.error }),
			...(status === "closed" || status === "failed" ? { endedAt: now } : {}),
			updatedAt: now,
		})
		.where(eq(browserSession.id, id))
		.returning();
	return row ?? null;
}

export async function setBrowserController(db: Db, id: string, controller: BrowserController) {
	const [row] = await db
		.update(browserSession)
		.set({ controller, updatedAt: new Date() })
		.where(eq(browserSession.id, id))
		.returning();
	return row ?? null;
}

/** Stores the newest frame and returns the key it replaced, so it can be removed. */
export async function setBrowserFrame(db: Db, id: string, frameKey: string, seq: number) {
	const [previous] = await db
		.select({ frameKey: browserSession.frameKey })
		.from(browserSession)
		.where(eq(browserSession.id, id))
		.limit(1);
	const [row] = await db
		.update(browserSession)
		.set({ frameKey, frameSeq: seq, frameAt: new Date(), updatedAt: new Date() })
		.where(eq(browserSession.id, id))
		.returning();
	return { replaced: previous?.frameKey ?? null, session: row ?? null };
}

/** The pane asked for a frame recently. */
export async function touchBrowserViewer(db: Db, id: string) {
	await db
		.update(browserSession)
		.set({ viewerAt: new Date() })
		.where(and(eq(browserSession.id, id), eq(browserSession.status, "live")));
}

export async function closeBrowserSession(db: Db, id: string, error?: string) {
	return setBrowserSessionStatus(db, id, error ? "failed" : "closed", { error: error ?? null });
}

/** A run ended, was retried, or was swept: no live session may outlive it. */
export async function closeBrowserSessionsForRun(db: Db, runId: string) {
	const now = new Date();
	await db
		.update(browserSession)
		.set({ status: "closed", endedAt: now, updatedAt: now })
		.where(
			and(
				eq(browserSession.runId, runId),
				inArray(browserSession.status, ["starting", "live"]),
			),
		);
}

export type NewBrowserCommand = {
	sessionId: string;
	userId: string;
	kind: BrowserCommandKind;
	payload: BrowserCommandPayload;
};

export async function enqueueBrowserCommand(db: Db, input: NewBrowserCommand) {
	const [row] = await db.insert(browserCommand).values(input).returning();
	return row as BrowserCommandRow;
}

/** Takes queued input, oldest first, so the worker can apply it. */
export function claimBrowserCommands(db: Db, sessionId: string, limit = 5) {
	return db.transaction(async (tx) => {
		const rows = await tx
			.select()
			.from(browserCommand)
			.where(and(eq(browserCommand.sessionId, sessionId), eq(browserCommand.status, "queued")))
			.orderBy(asc(browserCommand.createdAt))
			.limit(limit)
			.for("update", { skipLocked: true });
		if (rows.length === 0) return [];
		await tx
			.update(browserCommand)
			.set({ status: "claimed" })
			.where(inArray(browserCommand.id, rows.map((row) => row.id)));
		return rows.map((row) => ({ ...row, status: "claimed" as const }));
	});
}

export async function finishBrowserCommand(
	db: Db,
	id: string,
	ok: boolean,
	error?: string,
) {
	await db
		.update(browserCommand)
		.set({
			status: ok ? "applied" : "failed",
			error: ok ? null : (error ?? "The browser did not apply this."),
			appliedAt: new Date(),
		})
		.where(eq(browserCommand.id, id));
}

export function listBrowserCommands(db: Db, sessionId: string) {
	return db
		.select()
		.from(browserCommand)
		.where(eq(browserCommand.sessionId, sessionId))
		.orderBy(asc(browserCommand.createdAt));
}
