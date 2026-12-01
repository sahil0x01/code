import type { ConnectionModel } from "@prefill/models/providers";
import { and, asc, count, eq, ne } from "drizzle-orm";
import type { Db } from "./index";
import { modelConnection, userPreference } from "./schema";

export const MAX_CONNECTIONS = 20;

// Never includes the key, so a page cannot receive it by accident.
const shown = {
	id: modelConnection.id,
	provider: modelConnection.provider,
	label: modelConnection.label,
	baseUrl: modelConnection.baseUrl,
	keyLast4: modelConnection.keyLast4,
	models: modelConnection.models,
	modelsLoadedAt: modelConnection.modelsLoadedAt,
	maxRunTokens: modelConnection.maxRunTokens,
	readsImages: modelConnection.readsImages,
	createdAt: modelConnection.createdAt,
	testedAt: modelConnection.testedAt,
};

export function listConnections(db: Db, userId: string) {
	return db
		.select(shown)
		.from(modelConnection)
		.where(eq(modelConnection.userId, userId))
		.orderBy(asc(modelConnection.createdAt));
}

export type Connection = Awaited<ReturnType<typeof listConnections>>[number];

/** The stored row with the encrypted key, only for its owner. */
export async function getConnectionSecret(db: Db, userId: string, id: string) {
	const [row] = await db
		.select()
		.from(modelConnection)
		.where(and(eq(modelConnection.id, id), eq(modelConnection.userId, userId)));
	return row ?? null;
}

export type AddConnectionResult = { ok: true } | { ok: false; reason: "too_many" | "name_taken" };

export function addConnection(db: Db, input: typeof modelConnection.$inferInsert) {
	return db.transaction(async (tx): Promise<AddConnectionResult> => {
		const [row] = await tx.select({ n: count() }).from(modelConnection).where(eq(modelConnection.userId, input.userId));
		if ((row?.n ?? 0) >= MAX_CONNECTIONS) return { ok: false, reason: "too_many" };
		const added = await tx
			.insert(modelConnection)
			.values(input)
			.onConflictDoNothing({ target: [modelConnection.userId, modelConnection.label] })
			.returning({ id: modelConnection.id });
		return added.length > 0 ? { ok: true } : { ok: false, reason: "name_taken" };
	});
}

/** Replaces the connection's model list with what its key lists now. */
export async function setConnectionModels(db: Db, userId: string, id: string, models: ConnectionModel[]) {
	const rows = await db
		.update(modelConnection)
		.set({ models, modelsLoadedAt: new Date() })
		.where(and(eq(modelConnection.id, id), eq(modelConnection.userId, userId)))
		.returning({ id: modelConnection.id });
	return rows.length > 0;
}

/** Renames a connection. Its models are shown under this name in the chat. */
export function renameConnection(db: Db, userId: string, id: string, label: string) {
	return db.transaction(async (tx): Promise<{ ok: true } | { ok: false; reason: "name_taken" | "not_found" }> => {
		const [taken] = await tx
			.select({ id: modelConnection.id })
			.from(modelConnection)
			.where(and(eq(modelConnection.userId, userId), eq(modelConnection.label, label), ne(modelConnection.id, id)));
		if (taken) return { ok: false, reason: "name_taken" };
		const rows = await tx
			.update(modelConnection)
			.set({ label })
			.where(and(eq(modelConnection.id, id), eq(modelConnection.userId, userId)))
			.returning({ id: modelConnection.id });
		return rows.length > 0 ? { ok: true } : { ok: false, reason: "not_found" };
	});
}

export async function markConnectionTested(db: Db, userId: string, id: string) {
	await db
		.update(modelConnection)
		.set({ testedAt: new Date() })
		.where(and(eq(modelConnection.id, id), eq(modelConnection.userId, userId)));
}

/** Removing the last connection switches the user back to credits, since own keys need one. */
export function deleteConnection(db: Db, userId: string, id: string) {
	return db.transaction(async (tx) => {
		const rows = await tx
			.delete(modelConnection)
			.where(and(eq(modelConnection.id, id), eq(modelConnection.userId, userId)))
			.returning({ id: modelConnection.id });
		const [left] = await tx.select({ n: count() }).from(modelConnection).where(eq(modelConnection.userId, userId));
		if ((left?.n ?? 0) === 0) {
			await tx
				.update(userPreference)
				.set({ modelSource: "credits", updatedAt: new Date() })
				.where(eq(userPreference.userId, userId));
		}
		return rows.length > 0;
	});
}
