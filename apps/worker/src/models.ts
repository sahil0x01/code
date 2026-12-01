import { createHash } from "node:crypto";
import { PLATFORM_MODEL_IDS, type PlatformModelId } from "@prefill/agent";
import { type Db, getConnectionSecret } from "@prefill/db";
import {
	callSettings,
	checkBaseUrl,
	createUserModel,
	explainModelError,
	ownInputs,
	parseOwnModelKey,
	priceUsage,
} from "@prefill/models";
import type { RunnerDeps } from "@prefill/runner";
import { decryptModelKey } from "@prefill/secrets";

// The names the chat offers (apps/web/src/lib/chat.ts).
export function platformModelId(modelKey: string): PlatformModelId {
	const id = PLATFORM_MODEL_IDS.find((known) => known === modelKey);
	if (!id) throw new Error(`Unknown model: ${modelKey}`);
	return id;
}

/**
 * A provider's session id for a chat: the same for every run in the chat, so the provider can
 * route and cache it, without giving out our chat id.
 */
export const sessionOf = (chatId: string) => createHash("sha256").update(`prefill-session:${chatId}`).digest("hex").slice(0, 32);

/** Loads a user's model for one run and decrypts its key. */
export function ownModels(db: Db, key: Buffer, allowPrivate: boolean): NonNullable<RunnerDeps["ownModel"]> {
	return async ({ userId, chatId, modelKey, reasoning }) => {
		const own = parseOwnModelKey(modelKey);
		const row = own ? await getConnectionSecret(db, userId, own.connectionId) : null;
		if (!own || !row) throw new Error("The model this message used was removed. Pick another and send it again.");
		const apiKey = decryptModelKey(key, row, row.keyEncrypted);
		if (row.baseUrl) await checkBaseUrl(row.baseUrl, { allowPrivate });
		// What the key listed for this model when the connection was saved or updated.
		const listed = row.models.find((model) => model.id === own.modelId);
		const price = listed?.price ?? null;
		const config = { provider: row.provider, modelId: own.modelId, apiKey, baseUrl: row.baseUrl };
		return {
			inputs: ownInputs(row.provider, own.modelId, listed?.inputs ?? null, row.readsImages),
			apiKey,
			model: createUserModel(config, { allowPrivate, session: sessionOf(chatId) }),
			settings: callSettings(row.provider, reasoning, listed?.maxOutputTokens, listed?.thinking ?? null),
			cost: ({ usage }) =>
				price
					? priceUsage(price, {
							inputTokens: usage.inputTokens ?? 0,
							cacheReadTokens: usage.inputTokenDetails?.cacheReadTokens ?? 0,
							cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
							outputTokens: usage.outputTokens ?? 0,
						})
					: 0,
			maxTokens: row.maxRunTokens ?? undefined,
			contextTokens: listed?.contextTokens ?? undefined,
			explain: (error) => explainModelError(error, apiKey),
		};
	};
}
