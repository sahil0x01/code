import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import { chat, createChat, mergeSinceOf, requestMerge, takeMergesDue } from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

async function chatWithPull() {
	const userId = await fixtures.user();
	const projectId = await fixtures.project(userId);
	const created = await createChat(db, { userId, projectId, baseBranch: "main", model: "deepseek-flash", content: "Go" });
	if (!created.ok) throw new Error(created.reason);
	await db.update(chat).set({ pullRequestNumber: 7 }).where(eq(chat.id, created.chatId));
	return { userId, chatId: created.chatId, runId: created.runId };
}

describe("merge watching", () => {
	it("knows when a merge was asked for, and takes only the chat it is given", async () => {
		const first = await chatWithPull();
		const second = await chatWithPull();
		const { run } = await import("./schema");
		for (const { runId } of [first, second]) {
			await db.update(run).set({ status: "succeeded", finishedAt: new Date() }).where(eq(run.id, runId));
		}
		expect(await mergeSinceOf(db, first.chatId)).toBeNull();
		expect(await requestMerge(db, first.userId, first.chatId, "abc")).toBe(true);
		expect(await requestMerge(db, second.userId, second.chatId, "def")).toBe(true);
		expect(await mergeSinceOf(db, first.chatId)).toBeInstanceOf(Date);

		expect(await takeMergesDue(db, { olderThanMs: 0, limit: 10, chatId: first.chatId })).toEqual([first.chatId]);
		// Just looked at, so not taken again until the interval passes.
		expect(await takeMergesDue(db, { olderThanMs: 60_000, limit: 10, chatId: first.chatId })).toEqual([]);
	});
});
