import { count, eq } from "drizzle-orm";
import type { Db } from "./index";
import { type ModelSource, modelConnection, userPreference } from "./schema";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type Preferences = {
	notifyRunFinished: boolean;
	notifyRunFailed: boolean;
};

export const defaultPreferences: Preferences = {
	notifyRunFinished: true,
	notifyRunFailed: true,
};

export async function getPreferences(
	db: Db,
	userId: string,
): Promise<Preferences> {
	const [row] = await db
		.select({
			notifyRunFinished: userPreference.notifyRunFinished,
			notifyRunFailed: userPreference.notifyRunFailed,
		})
		.from(userPreference)
		.where(eq(userPreference.userId, userId));

	return row ?? defaultPreferences;
}

export async function savePreferences(
	db: Db,
	userId: string,
	prefs: Preferences,
) {
	await db
		.insert(userPreference)
		.values({ userId, ...prefs })
		.onConflictDoUpdate({
			target: userPreference.userId,
			set: { ...prefs, updatedAt: new Date() },
		});
}

export async function getModelSource(db: Db | Tx, userId: string): Promise<ModelSource> {
	const [row] = await db
		.select({ source: userPreference.modelSource })
		.from(userPreference)
		.where(eq(userPreference.userId, userId));
	return row?.source ?? "credits";
}

/** Switches between our models and the user's own. Own keys need at least one saved connection. */
export function setModelSource(db: Db, userId: string, source: ModelSource) {
	return db.transaction(async (tx) => {
		if (source === "own") {
			const [row] = await tx.select({ n: count() }).from(modelConnection).where(eq(modelConnection.userId, userId));
			if ((row?.n ?? 0) === 0) return false;
		}
		await tx
			.insert(userPreference)
			.values({ userId, modelSource: source })
			.onConflictDoUpdate({ target: userPreference.userId, set: { modelSource: source, updatedAt: new Date() } });
		return true;
	});
}
