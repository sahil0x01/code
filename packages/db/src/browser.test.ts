import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import {
	browserSession,
	claimBrowserCommands,
	claimRun,
	createBrowserSession,
	createChat,
	deleteChat,
	enqueueBrowserCommand,
	finishBrowserCommand,
	finishRun,
	getActiveBrowserSession,
	getBrowserSession,
	getLatestBrowserSession,
	listBrowserCommands,
	setBrowserController,
	setBrowserFrame,
	setBrowserSessionStatus,
	touchBrowserViewer,
} from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

async function running() {
	const userId = await fixtures.user();
	const projectId = await fixtures.project(userId);
	const created = await createChat(db, {
		userId,
		projectId,
		baseBranch: "main",
		model: "deepseek-v4-pro",
		content: "Change the checkout page",
	});
	if (!created.ok) throw new Error(created.reason);
	const claimed = await claimRun(db, created.runId);
	if (!claimed.ok) throw new Error(claimed.reason);
	return { userId, chatId: created.chatId, runId: created.runId, attempt: claimed.run.attempt };
}

describe("live browser sessions", () => {
	it("goes from starting to live, stores frames and closes with the run", async () => {
		const owner = await running();
		const session = await createBrowserSession(db, owner);
		expect(session).toMatchObject({ status: "starting", controller: "agent" });

		await setBrowserSessionStatus(db, session.id, "live", { url: "http://127.0.0.1:3000/" });
		const live = await getActiveBrowserSession(db, owner.userId, owner.chatId);
		expect(live).toMatchObject({ id: session.id, status: "live", url: "http://127.0.0.1:3000/" });

		await touchBrowserViewer(db, session.id);
		const first = await setBrowserFrame(db, session.id, "browser/frames/1.jpg", 1);
		expect(first.replaced).toBeNull();
		const second = await setBrowserFrame(db, session.id, "browser/frames/2.jpg", 2);
		expect(second.replaced).toBe("browser/frames/1.jpg");
		expect(second.session).toMatchObject({ frameKey: "browser/frames/2.jpg", frameSeq: 2 });

		await setBrowserController(db, session.id, "user");
		expect((await getBrowserSession(db, session.id))?.controller).toBe("user");

		await finishRun(db, owner.runId, { status: "succeeded", stopReason: "completed" }, owner.attempt);
		const closed = await getLatestBrowserSession(db, owner.userId, owner.chatId);
		expect(closed).toMatchObject({ status: "closed" });
		expect(closed?.endedAt).toBeInstanceOf(Date);
	});

	it("queues user input and claims it once", async () => {
		const owner = await running();
		const session = await createBrowserSession(db, owner);
		await setBrowserSessionStatus(db, session.id, "live", { url: "http://127.0.0.1:3000/" });

		await enqueueBrowserCommand(db, {
			sessionId: session.id,
			userId: owner.userId,
			kind: "click",
			payload: { x: 10, y: 20 },
		});
		await enqueueBrowserCommand(db, {
			sessionId: session.id,
			userId: owner.userId,
			kind: "type",
			payload: { text: "hello" },
		});

		const claimed = await claimBrowserCommands(db, session.id, 5);
		expect(claimed.map((command) => command.kind)).toEqual(["click", "type"]);
		expect(await claimBrowserCommands(db, session.id, 5)).toEqual([]);

		await finishBrowserCommand(db, claimed[0]!.id, true);
		await finishBrowserCommand(db, claimed[1]!.id, false, "the page was gone");
		const rows = await listBrowserCommands(db, session.id);
		expect(rows.map((row) => row.status)).toEqual(["applied", "failed"]);
		expect(rows[1]?.error).toBe("the page was gone");
	});

	it("is closed by a new attempt, and removed with its chat", async () => {
		const owner = await running();
		const session = await createBrowserSession(db, owner);
		await setBrowserSessionStatus(db, session.id, "live", { url: "http://127.0.0.1:3000/" });
		await finishRun(db, owner.runId, { status: "cancelled", stopReason: "aborted" }, owner.attempt);
		expect((await getBrowserSession(db, session.id))?.status).toBe("closed");

		const chatId = owner.chatId;
		await deleteChat(db, owner.userId, chatId);
		expect(await db.select().from(browserSession).where(eq(browserSession.id, session.id))).toHaveLength(0);
	});
});
