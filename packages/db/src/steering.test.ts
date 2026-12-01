import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import {
	addMessage,
	claimRun,
	createChat,
	listMessages,
	listRuns,
	listSteering,
	loadRunContext,
	markSteered,
	requestStop,
} from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

/** A chat whose first run is working. */
async function working() {
	const userId = await fixtures.user();
	const projectId = await fixtures.project(userId);
	const created = await createChat(db, {
		userId,
		projectId,
		baseBranch: "main",
		model: "deepseek-v4-pro",
		content: "Build the page",
		reasoning: "low",
		verify: true,
	});
	if (!created.ok) throw new Error(created.reason);
	const claim = await claimRun(db, created.runId);
	if (!claim.ok) throw new Error(claim.reason);
	return { userId, chatId: created.chatId, runId: created.runId, attempt: claim.run.attempt };
}

async function send(userId: string, chatId: string, content: string, steer: boolean) {
	const sent = await addMessage(db, { userId, chatId, model: "glm-5.2", reasoning: "high", content, steer });
	if (!sent.ok) throw new Error(sent.reason);
	return sent;
}

describe("steering", () => {
	it("keeps the running run's settings for a steered message", async () => {
		const { userId, chatId } = await working();
		await send(userId, chatId, "Use blue", true);

		const queued = (await listRuns(db, userId, chatId)).at(-1);
		expect(queued).toMatchObject({ steer: true, model: "deepseek-v4-pro", reasoning: "low", verify: true });
	});

	it("queues an ordinary follow-up when nothing is running", async () => {
		const userId = await fixtures.user();
		const projectId = await fixtures.project(userId);
		const created = await createChat(db, { userId, projectId, baseBranch: "main", model: "deepseek-v4-pro", content: "Hi" });
		if (!created.ok) throw new Error(created.reason);
		await send(userId, created.chatId, "Use blue", true);

		const queued = (await listRuns(db, userId, created.chatId)).at(-1);
		expect(queued).toMatchObject({ steer: false, model: "glm-5.2" });
	});

	it("offers only the steering messages at the front of the queue", async () => {
		const { userId, chatId, runId, attempt } = await working();
		await send(userId, chatId, "First", true);
		await send(userId, chatId, "Second", true);
		await send(userId, chatId, "A follow-up", false);
		await send(userId, chatId, "Behind it", true);

		expect((await listSteering(db, runId, attempt)).map((m) => m.content)).toEqual(["First", "Second"]);
		expect(await listSteering(db, runId, attempt + 1)).toEqual([]);
	});

	it("offers nothing once the user asked to stop", async () => {
		const { userId, chatId, runId, attempt } = await working();
		await send(userId, chatId, "Use blue", true);
		await requestStop(db, userId, runId);

		expect(await listSteering(db, runId, attempt)).toEqual([]);
	});

	it("makes a read message part of the run, and a restart reads it again", async () => {
		const { userId, chatId, runId, attempt } = await working();
		const sent = await send(userId, chatId, "Use blue", true);

		expect(await markSteered(db, { runId, attempt, messageId: sent.messageId, stepIndex: 3 })).toBe(true);

		expect((await listRuns(db, userId, chatId)).map((r) => r.id)).toEqual([runId]);
		expect(await listSteering(db, runId, attempt)).toEqual([]);
		const shown = (await listMessages(db, userId, chatId)).find((m) => m.id === sent.messageId);
		expect(shown).toMatchObject({ steeredRunId: runId, steeredStep: 3 });

		const context = await loadRunContext(db, runId);
		expect(context?.messages.map((m) => m.content)).toEqual(["Build the page"]);
		expect(context?.steered.map((m) => m.content)).toEqual(["Use blue"]);
		// The removed run's job finds nothing to start.
		expect(await claimRun(db, sent.runId)).toEqual({ ok: false, reason: "not_found" });
	});

	it("does nothing for an attempt that was replaced", async () => {
		const { userId, chatId, runId, attempt } = await working();
		const sent = await send(userId, chatId, "Use blue", true);

		expect(await markSteered(db, { runId, attempt: attempt + 1, messageId: sent.messageId, stepIndex: 1 })).toBe(false);
		expect((await listRuns(db, userId, chatId)).map((r) => r.status)).toEqual(["running", "queued"]);
	});
});
