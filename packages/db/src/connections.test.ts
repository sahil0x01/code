import type { ConnectionModel } from "@prefill/models/providers";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import {
	addConnection,
	addMessage,
	createChat,
	deleteConnection,
	exportAccountData,
	getConnectionSecret,
	getModelSource,
	listConnections,
	listRuns,
	MAX_CONNECTIONS,
	modelConnection,
	renameConnection,
	setConnectionModels,
	setModelSource,
	user,
} from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

const listed = (id: string): ConnectionModel => ({
	id,
	tools: true,
	thinking: null,
	contextTokens: null,
	maxOutputTokens: null,
	price: null,
	inputs: null,
});

const connection = (userId: string, label = "Mine", models = ["claude-test", "claude-other"]) => ({
	id: crypto.randomUUID(),
	userId,
	provider: "anthropic" as const,
	label,
	keyEncrypted: "encrypted-secret",
	keyLast4: "1234",
	models: models.map(listed),
});

const own = (row: { id: string }, modelId: string) => `own:${row.id}:${modelId}`;

describe("model connections", () => {
	it("never lists or exports the stored key", async () => {
		const userId = await fixtures.user();
		await addConnection(db, connection(userId));
		const shown = await listConnections(db, userId);
		expect(shown).toHaveLength(1);
		expect(shown[0]?.models.map((model) => model.id)).toEqual(["claude-test", "claude-other"]);
		expect(JSON.stringify(shown)).not.toContain("encrypted-secret");
		expect(JSON.stringify(await exportAccountData(db, userId))).not.toContain("encrypted-secret");
	});

	it("keeps each user's connections to themselves", async () => {
		const mine = await fixtures.user();
		const theirs = await fixtures.user();
		const row = connection(mine);
		await addConnection(db, row);
		expect(await getConnectionSecret(db, theirs, row.id)).toBeNull();
		expect(await setConnectionModels(db, theirs, row.id, [])).toBe(false);
		expect(await deleteConnection(db, theirs, row.id)).toBe(false);
		expect(await listConnections(db, theirs)).toEqual([]);
	});

	it("refuses a repeated name and too many connections", async () => {
		const userId = await fixtures.user();
		expect(await addConnection(db, connection(userId))).toEqual({ ok: true });
		expect(await addConnection(db, connection(userId))).toEqual({ ok: false, reason: "name_taken" });
		for (let n = 1; n < MAX_CONNECTIONS; n++) await addConnection(db, connection(userId, `c${n}`));
		expect(await addConnection(db, connection(userId, "extra"))).toEqual({ ok: false, reason: "too_many" });
	});

	it("renames, but not to another connection's name or someone else's", async () => {
		const userId = await fixtures.user();
		const first = connection(userId, "First");
		await addConnection(db, first);
		await addConnection(db, connection(userId, "Second"));
		expect(await renameConnection(db, userId, first.id, "Second")).toEqual({ ok: false, reason: "name_taken" });
		expect(await renameConnection(db, userId, first.id, "OpenCode Go")).toEqual({ ok: true });
		expect((await listConnections(db, userId)).map((row) => row.label)).toEqual(["OpenCode Go", "Second"]);
		const other = await fixtures.user();
		expect(await renameConnection(db, other, first.id, "Mine now")).toEqual({ ok: false, reason: "not_found" });
	});

	it("goes when the account goes", async () => {
		const userId = await fixtures.user();
		await addConnection(db, connection(userId));
		await db.delete(user).where(eq(user.id, userId));
		expect(await db.select().from(modelConnection).where(eq(modelConnection.userId, userId))).toEqual([]);
	});

	it("records the model on a run, and refuses one that is not listed, gone or not theirs", async () => {
		const userId = await fixtures.user();
		const projectId = await fixtures.project(userId);
		const row = connection(userId, "Work key");
		await addConnection(db, row);
		const input = { userId, projectId, baseBranch: "main", content: "Fix it" };
		expect(await setModelSource(db, userId, "own")).toBe(true);

		// Any model on the key can be picked, without saving it on its own.
		const created = await createChat(db, { ...input, model: own(row, "claude-other") });
		if (!created.ok) throw new Error(created.reason);
		expect((await listRuns(db, userId, created.chatId))[0]?.modelLabel).toBe("claude-other · Work key");

		expect(await createChat(db, { ...input, model: own(row, "not-on-the-key") })).toEqual({
			ok: false,
			reason: "model_removed",
		});
		const other = await fixtures.user();
		const otherProject = await fixtures.project(other);
		expect(
			await createChat(db, { ...input, userId: other, projectId: otherProject, model: own(row, "claude-test") }),
		).toEqual({ ok: false, reason: "model_removed" });
		expect(await createChat(db, { ...input, model: `own:${row.id}` })).toEqual({ ok: false, reason: "model_removed" });

		// A model that left the key's list can no longer be sent.
		await setConnectionModels(db, userId, row.id, [listed("claude-test")]);
		expect(await addMessage(db, { userId, chatId: created.chatId, model: own(row, "claude-other"), content: "More" })).toEqual({
			ok: false,
			reason: "model_removed",
		});
		expect((await addMessage(db, { userId, chatId: created.chatId, model: own(row, "claude-test"), content: "More" })).ok).toBe(
			true,
		);

		await deleteConnection(db, userId, row.id);
		expect((await listRuns(db, userId, created.chatId))[0]?.modelLabel).toBe("claude-other · Work key");
	});

	it("uses either our models or the user's own keys, never both", async () => {
		const userId = await fixtures.user();
		const projectId = await fixtures.project(userId);
		const input = { userId, projectId, baseBranch: "main", content: "Fix it" };
		const row = connection(userId, "Mine");

		expect(await getModelSource(db, userId)).toBe("credits");
		// Own keys need a saved connection first.
		expect(await setModelSource(db, userId, "own")).toBe(false);
		await addConnection(db, row);
		expect(await createChat(db, { ...input, model: own(row, "claude-test") })).toEqual({ ok: false, reason: "wrong_source" });

		expect(await setModelSource(db, userId, "own")).toBe(true);
		expect(await createChat(db, { ...input, model: "deepseek-flash" })).toEqual({ ok: false, reason: "wrong_source" });
		expect((await createChat(db, { ...input, model: own(row, "claude-test") })).ok).toBe(true);

		// Removing the last connection switches back to credits.
		await deleteConnection(db, userId, row.id);
		expect(await getModelSource(db, userId)).toBe("credits");
		expect((await createChat(db, { ...input, model: "deepseek-flash" })).ok).toBe(true);
	});
});
