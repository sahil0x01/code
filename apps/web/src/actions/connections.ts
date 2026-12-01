"use server";

import {
	addConnection as saveConnection,
	deleteConnection,
	getConnectionSecret,
	markConnectionTested,
	renameConnection as saveName,
	setConnectionModels,
} from "@prefill/db";
import {
	type ConnectionModel,
	catalogModels,
	checkBaseUrl,
	checkModel,
	isProviderId,
	listKeyModels,
	PROVIDERS,
	type ProviderId,
	UnsafeUrlError,
} from "@prefill/models";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { env } from "@/env";
import { allowModelCheck } from "@/lib/rate";
import { db } from "@/server/db";
import { decryptModelKey, encryptModelKey } from "@/server/secrets";
import { requireSession } from "@/server/session";

export type ConnectionState =
	| { status: "idle" }
	| { status: "success"; message: string }
	| { status: "error"; message: string };

const failed = (message: string): ConnectionState => ({ status: "error", message });
const TOO_FAST = "Too many tests. Wait a minute and try again.";
const rules = () => ({ allowPrivate: env.ALLOW_PRIVATE_MODEL_URLS });

const modelId = z.string().trim().min(1).max(200).regex(/^\S+$/);
const input = z.object({
	provider: z.custom<ProviderId>(isProviderId),
	label: z.string().trim().max(60),
	apiKey: z.string().trim().min(8).max(500).regex(/^[\x21-\x7e]+$/),
	baseUrl: z.string().trim().max(500),
	testModel: z.union([z.literal(""), modelId]),
	maxRunTokens: z.union([z.literal(""), z.coerce.number().int().min(10_000).max(100_000_000)]),
});

type Loaded = { ok: true; models: ConnectionModel[] } | { ok: false; message: string };

/**
 * The chat models a key can use. A provider that does not list its models can still be used
 * with the one model the user names.
 */
async function loadModels(
	provider: ProviderId,
	apiKey: string,
	baseUrl: string | null,
	named: string | null,
): Promise<Loaded> {
	const listed = await listKeyModels({ provider, apiKey, baseUrl }, rules());
	const names = listed.ok ? listed.names : named ? [named] : null;
	if (!names) return { ok: false, message: `${listed.ok ? "" : listed.message} You can also name a model to test with.`.trim() };
	const models = await catalogModels(provider, names, fetch, baseUrl);
	if (models.length === 0) return { ok: false, message: "None of the models on this key can work as an agent here." };
	return { ok: true, models };
}

/** The model to test with: the one asked for, or else the cheapest known tool-caller. */
function testModelOf(models: ConnectionModel[], wanted: string | null) {
	if (wanted) return models.find((model) => model.id === wanted)?.id ?? wanted;
	const cost = (model: ConnectionModel) => (model.tools === true ? 0 : 1e9) + (model.price?.input ?? 1e6);
	return [...models].sort((a, b) => cost(a) - cost(b))[0]?.id ?? null;
}

const count = (models: ConnectionModel[]) => `${models.length} ${models.length === 1 ? "model" : "models"}`;

/** Lists the key's models, tests one, and saves the key once for all of them. */
export async function addConnection(_previous: ConnectionState, formData: FormData): Promise<ConnectionState> {
	const { user } = await requireSession();
	const parsed = input.safeParse({
		provider: formData.get("provider"),
		label: formData.get("label") ?? "",
		apiKey: formData.get("apiKey"),
		baseUrl: formData.get("baseUrl") ?? "",
		testModel: formData.get("testModel") ?? "",
		maxRunTokens: formData.get("maxRunTokens") ?? "",
	});
	if (!parsed.success) {
		return failed("Check the key, any model name, and that any token limit is at least 10,000.");
	}
	const { provider, apiKey, maxRunTokens } = parsed.data;
	if (!allowModelCheck(user.id)) return failed(TOO_FAST);

	try {
		const baseUrl = provider === "openai-compatible" ? await checkBaseUrl(parsed.data.baseUrl, rules()) : null;
		const loaded = await loadModels(provider, apiKey, baseUrl, parsed.data.testModel || null);
		if (!loaded.ok) return failed(loaded.message);
		const tested = testModelOf(loaded.models, parsed.data.testModel || null);
		if (!tested) return failed("Name a model to test with.");
		const checked = await checkModel({ provider, modelId: tested, apiKey, baseUrl }, rules());
		if (!checked.ok) return failed(`${tested}: ${checked.message}`);

		const id = crypto.randomUUID();
		const owner = { id, userId: user.id, provider, baseUrl };
		const fallbackLabel = baseUrl ? new URL(baseUrl).host : (PROVIDERS.find((p) => p.id === provider)?.label ?? provider);
		const added = await saveConnection(db, {
			...owner,
			label: parsed.data.label || fallbackLabel,
			keyEncrypted: encryptModelKey(owner, apiKey),
			keyLast4: apiKey.slice(-4),
			models: loaded.models,
			maxRunTokens: maxRunTokens === "" ? null : maxRunTokens,
			readsImages: provider === "openai-compatible" && formData.get("readsImages") === "on",
		});
		if (!added.ok) {
			return failed(
				added.reason === "name_taken"
					? "You already have a connection with that name. Give this one another name."
					: "You have reached the limit of saved keys. Remove one first.",
			);
		}
		revalidatePath("/dashboard", "layout");
		return { status: "success", message: `Saved. ${count(loaded.models)} to pick from in the chat (tested ${tested}).` };
	} catch (error) {
		if (error instanceof UnsafeUrlError) return failed(error.message);
		// The error is not logged: it can hold the request that carried the key.
		console.error("add connection failed", error instanceof Error ? error.name : "unknown");
		return failed("Something went wrong. Try again.");
	}
}

const idInput = z.object({ id: z.uuid() });

/** Loads the stored key for one of the user's connections. */
async function secretOf(userId: string, formData: FormData) {
	const parsed = idInput.safeParse({ id: formData.get("id") });
	if (!parsed.success) return null;
	const row = await getConnectionSecret(db, userId, parsed.data.id);
	if (!row) return null;
	if (row.baseUrl) await checkBaseUrl(row.baseUrl, rules());
	return { row, apiKey: decryptModelKey(row, row.keyEncrypted) };
}

/** Asks the provider again which models the key can use, and keeps the new list. */
export async function refreshConnection(_previous: ConnectionState, formData: FormData): Promise<ConnectionState> {
	const { user } = await requireSession();
	if (!allowModelCheck(user.id)) return failed(TOO_FAST);
	try {
		const found = await secretOf(user.id, formData);
		if (!found) return failed("That key was not found.");
		const { row, apiKey } = found;
		const listed = await listKeyModels({ provider: row.provider, apiKey, baseUrl: row.baseUrl }, rules());
		if (!listed.ok) return failed(listed.message);
		const models = await catalogModels(row.provider, listed.names, fetch, row.baseUrl);
		if (models.length === 0) return failed("None of the models on this key can work as an agent here.");
		await setConnectionModels(db, user.id, row.id, models);
		revalidatePath("/dashboard", "layout");
		return { status: "success", message: `Updated: ${count(models)}.` };
	} catch (error) {
		if (error instanceof UnsafeUrlError) return failed(error.message);
		console.error("refresh connection failed", error instanceof Error ? error.name : "unknown");
		return failed("Something went wrong. Try again.");
	}
}

/** One small call on the cheapest known tool model, to show the key still works. */
export async function testConnection(_previous: ConnectionState, formData: FormData): Promise<ConnectionState> {
	const { user } = await requireSession();
	if (!allowModelCheck(user.id)) return failed(TOO_FAST);
	try {
		const found = await secretOf(user.id, formData);
		if (!found) return failed("That key was not found.");
		const { row, apiKey } = found;
		const tested = testModelOf(row.models, null);
		if (!tested) return failed("This key has no models. Press Update models first.");
		const checked = await checkModel({ provider: row.provider, modelId: tested, apiKey, baseUrl: row.baseUrl }, rules());
		if (!checked.ok) return failed(`${tested}: ${checked.message}`);
		await markConnectionTested(db, user.id, row.id);
		revalidatePath("/dashboard", "layout");
		return { status: "success", message: `It works (tested ${tested}).` };
	} catch (error) {
		if (error instanceof UnsafeUrlError) return failed(error.message);
		console.error("test connection failed", error instanceof Error ? error.name : "unknown");
		return failed("Something went wrong. Try again.");
	}
}

export async function removeConnection(formData: FormData) {
	const { user } = await requireSession();
	const parsed = idInput.safeParse({ id: formData.get("id") });
	if (!parsed.success) return;
	await deleteConnection(db, user.id, parsed.data.id);
	revalidatePath("/dashboard", "layout");
}

const renameInput = z.object({ id: z.uuid(), label: z.string().trim().min(1).max(60) });

/** Changes the name the key's models are shown under in the chat. */
export async function renameConnection(_previous: ConnectionState, formData: FormData): Promise<ConnectionState> {
	const { user } = await requireSession();
	const parsed = renameInput.safeParse({ id: formData.get("id"), label: formData.get("label") });
	if (!parsed.success) return failed("Enter a name of up to 60 characters.");
	const renamed = await saveName(db, user.id, parsed.data.id, parsed.data.label);
	if (!renamed.ok) {
		return failed(renamed.reason === "name_taken" ? "Another key already has that name." : "That key was not found.");
	}
	revalidatePath("/dashboard", "layout");
	return { status: "success", message: "Renamed." };
}
