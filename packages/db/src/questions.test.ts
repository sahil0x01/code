import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import {
	answerRunQuestion,
	cancelPendingRunQuestions,
	claimRun,
	countRunQuestions,
	createChat,
	createRunQuestion,
	exportAccountData,
	finishRun,
	getPendingRunQuestion,
	getRunQuestion,
	listPendingRunQuestions,
	listRunQuestions,
	releaseRun,
	run,
	runQuestion,
	type RunQuestion,
} from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

const questions: RunQuestion[] = [
	{
		header: "Auth",
		question: "Which session should the settings page use?",
		options: [
			{ label: "Existing session", description: "Reuse the cookie.", recommended: true },
			{ label: "API token", description: "Add a token." },
		],
	},
	{
		header: "Scope",
		question: "What should change?",
		options: [{ label: "Settings only" }, { label: "Settings and docs" }],
		multiSelect: true,
	},
];

const answers = [
	{ header: "Auth", selected: ["Existing session"], custom: null, skipped: false },
	{ header: "Scope", selected: ["Settings only"], custom: "Also update the docs.", skipped: false },
];

async function running() {
	const userId = await fixtures.user();
	const projectId = await fixtures.project(userId);
	const created = await createChat(db, {
		userId,
		projectId,
		baseBranch: "main",
		model: "deepseek-v4-pro",
		content: "Build the settings page",
	});
	if (!created.ok) throw new Error(`createChat failed: ${created.reason}`);
	const claimed = await claimRun(db, created.runId);
	if (!claimed.ok) throw new Error(`claimRun failed: ${claimed.reason}`);
	return { userId, chatId: created.chatId, runId: created.runId, attempt: claimed.run.attempt };
}

async function ask(input: Awaited<ReturnType<typeof running>>, toolCallId = crypto.randomUUID()) {
	return createRunQuestion(db, {
		...input,
		toolCallId,
		questions,
		expiresAt: new Date(Date.now() + 15 * 60_000),
	});
}

describe("run questions", () => {
	it("stores a batch and answers it once", async () => {
		const owner = await running();
		const row = await ask(owner);
		expect(row.status).toBe("pending");

		const result = await answerRunQuestion(db, owner.userId, row.id, answers);
		expect(result).toEqual({ ok: true, chatId: owner.chatId, runId: owner.runId });

		const after = await getRunQuestion(db, row.id);
		expect(after).toMatchObject({ status: "answered", answers });
		expect(after?.answeredAt).toBeInstanceOf(Date);

		expect(await answerRunQuestion(db, owner.userId, row.id, answers)).toEqual({
			ok: false,
			reason: "not_pending",
		});
	});

	it("refuses an answer that does not match the offered choices", async () => {
		const owner = await running();
		const row = await ask(owner);

		const result = await answerRunQuestion(db, owner.userId, row.id, [
			{ header: "Auth", selected: ["Something else"], custom: null, skipped: false },
			answers[1]!,
		]);
		expect(result).toEqual({ ok: false, reason: "invalid" });
		expect((await getRunQuestion(db, row.id))?.status).toBe("pending");
	});

	it("refuses another user's question", async () => {
		const owner = await running();
		const other = await fixtures.user();
		const row = await ask(owner);

		expect(await answerRunQuestion(db, other, row.id, answers)).toEqual({
			ok: false,
			reason: "not_found",
		});
	});

	it("expires a question whose time ran out", async () => {
		const owner = await running();
		const row = await createRunQuestion(db, {
			...owner,
			toolCallId: crypto.randomUUID(),
			questions,
			expiresAt: new Date(Date.now() - 1_000),
		});

		expect(await answerRunQuestion(db, owner.userId, row.id, answers)).toEqual({
			ok: false,
			reason: "expired",
		});
		expect((await getRunQuestion(db, row.id))?.status).toBe("expired");
	});

	it("stops accepting an answer when the run is no longer on that attempt", async () => {
		const owner = await running();
		const row = await createRunQuestion(db, {
			...owner,
			attempt: owner.attempt + 1,
			toolCallId: crypto.randomUUID(),
			questions,
			expiresAt: new Date(Date.now() + 60_000),
		});

		expect(await answerRunQuestion(db, owner.userId, row.id, answers)).toEqual({
			ok: false,
			reason: "run_not_running",
		});
	});

	it("cancels pending questions when a run finishes or a new attempt starts", async () => {
		const first = await running();
		const beforeFinish = await ask(first);
		await finishRun(db, first.runId, { status: "succeeded", stopReason: "completed" }, first.attempt);
		expect((await getRunQuestion(db, beforeFinish.id))?.status).toBe("cancelled");

		const second = await running();
		const beforeRetry = await ask(second);
		await releaseRun(db, second.runId, second.attempt);
		expect((await claimRun(db, second.runId)).ok).toBe(true);
		expect((await getRunQuestion(db, beforeRetry.id))?.status).toBe("cancelled");
	});

	it("finds pending questions for the chat and the inbox", async () => {
		const owner = await running();
		const row = await ask(owner);

		const forChat = await listRunQuestions(db, owner.userId, owner.chatId);
		expect(forChat.map((question) => question.id)).toContain(row.id);
		expect(await countRunQuestions(db, owner.runId)).toBe(1);

		const pending = await listPendingRunQuestions(db, owner.userId);
		expect(pending).toHaveLength(1);
		expect(pending[0]).toMatchObject({ id: row.id, header: "Auth", runId: owner.runId });

		const forRun = await getPendingRunQuestion(db, owner.userId, owner.runId);
		expect(forRun?.id).toBe(row.id);

		await cancelPendingRunQuestions(db, owner.runId, "expired");
		expect(await listPendingRunQuestions(db, owner.userId)).toHaveLength(0);
	});

	it("is removed with its chat and included in the account export", async () => {
		const owner = await running();
		const row = await ask(owner);
		await answerRunQuestion(db, owner.userId, row.id, answers);

		const exported = await exportAccountData(db, owner.userId);
		expect(exported?.questions).toEqual([
			expect.objectContaining({ id: row.id, runId: owner.runId, status: "answered" }),
		]);

		await db.delete(run).where(eq(run.id, owner.runId));
		expect(await db.select().from(runQuestion).where(eq(runQuestion.id, row.id))).toHaveLength(0);
	});
});
