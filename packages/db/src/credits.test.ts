import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { connect, Fixtures } from "../test/fixtures";
import {
	account,
	addCredits,
	addInvite,
	addMessage,
	addSandboxCost,
	addRunUsage,
	availableCredits,
	cancelRun,
	chargeWeb,
	claimRun,
	createChat,
	creditBalance,
	deleteUninvitedUser,
	finishRun,
	githubIdOf,
	grantFreeCredits,
	hasClaimedFreeCredits,
	isInvited,
	listCreditEntries,
	listInvites,
	listUsersWithCredits,
	listWaitlist,
	monthOf,
	OUT_OF_CREDITS,
	refundWeb,
	revokeInvite,
	topUpAllFreeCredits,
	topUpFreeCredits,
	run,
	session,
	settleRuns,
	sweepStaleRuns,
	user,
} from "./index";

const db = connect();
const fixtures = new Fixtures(db);

afterAll(async () => {
	await fixtures.cleanup();
	await db.$client.end();
});

async function chatFor(userId: string, model = "deepseek-flash") {
	const projectId = await fixtures.project(userId);
	const result = await createChat(db, { userId, projectId, baseBranch: "main", model, content: "Go" });
	if (!result.ok) throw new Error(result.reason);
	return result;
}

describe("credits", () => {
	it("refuses new messages once nothing is left", async () => {
		const userId = await fixtures.user({ credits: 0 });
		const projectId = await fixtures.project(userId);
		const result = await createChat(db, { userId, projectId, baseBranch: "main", model: "deepseek-flash", content: "Go" });
		expect(result).toEqual({ ok: false, reason: "no_credits" });
	});

	it("counts what a working run has used, and charges it once it ends", async () => {
		const userId = await fixtures.user({ credits: 1_000_000 });
		const created = await chatFor(userId);

		await claimRun(db, created.runId, { credits: true });
		expect(await availableCredits(db, userId)).toBe(1_000_000);

		await addRunUsage(db, created.runId, { inputTokens: 10, outputTokens: 10, cost: 100_000 }, 1);
		await addSandboxCost(db, created.runId, 0, 90_000);
		// 100,000 x 1.2 for the model, and two started minutes of runtime.
		expect(await availableCredits(db, userId)).toBe(870_000);
		expect(await creditBalance(db, userId)).toBe(1_000_000);

		await finishRun(db, created.runId, { status: "succeeded", stopReason: "completed" });
		expect(await creditBalance(db, userId)).toBe(870_000);
	});

	it("lets every run draw on the whole balance, and none start once it is used", async () => {
		const userId = await fixtures.user({ credits: 100_000 });
		const first = await chatFor(userId);
		const second = await chatFor(userId);
		const third = await chatFor(userId);

		expect((await claimRun(db, first.runId, { credits: true })).ok).toBe(true);
		expect((await claimRun(db, second.runId, { credits: true })).ok).toBe(true);
		await addRunUsage(db, first.runId, { inputTokens: 10, outputTokens: 10, cost: 100_000 }, 1);

		expect(await claimRun(db, third.runId, { credits: true })).toEqual({ ok: false, reason: "no_credits" });
		const [row] = await db.select().from(run).where(eq(run.id, third.runId));
		expect(row).toMatchObject({ status: "failed", stopReason: "cost-limit", error: OUT_OF_CREDITS });
		const more = await addMessage(db, { userId, chatId: third.chatId, model: "deepseek-flash", content: "More" });
		expect(more).toEqual({ ok: false, reason: "no_credits" });
	});

	it("charges only runtime on the user's own model", async () => {
		const userId = await fixtures.user({ credits: 1_000_000 });
		const projectId = await fixtures.project(userId);
		const created = await createChat(db, { userId, projectId, baseBranch: "main", model: "deepseek-flash", content: "Go" });
		if (!created.ok) throw new Error(created.reason);
		await db.update(run).set({ model: "own:00000000-0000-0000-0000-000000000000" }).where(eq(run.id, created.runId));

		const claimed = await claimRun(db, created.runId, { credits: true });
		expect(claimed.ok).toBe(true);
		await addRunUsage(db, created.runId, { inputTokens: 10, outputTokens: 10, cost: 500_000 }, 1);
		await addSandboxCost(db, created.runId, 0, 1);
		await finishRun(db, created.runId, { status: "succeeded", stopReason: "completed" });
		expect(await creditBalance(db, userId)).toBe(1_000_000 - 5_000);
	});

	it("charges web use on any model, only while the credits cover it", async () => {
		const userId = await fixtures.user({ credits: 8_000 });
		const created = await chatFor(userId);
		await db.update(run).set({ model: "own:00000000-0000-0000-0000-000000000000" }).where(eq(run.id, created.runId));
		await claimRun(db, created.runId, { credits: true });
		const call = { runId: created.runId, userId, attempt: 1, cost: 1_000, limited: true };

		// Six searches cost 7,200 with the markup. A seventh would need 8,400.
		const paid = await Promise.all(Array.from({ length: 8 }, () => chargeWeb(db, call)));
		expect(paid.filter(Boolean)).toHaveLength(6);
		await refundWeb(db, created.runId, 1_000);
		expect(await chargeWeb(db, { ...call, attempt: 2 })).toBe(false);

		await finishRun(db, created.runId, { status: "succeeded", stopReason: "completed" });
		expect(await creditBalance(db, userId)).toBe(8_000 - 6_000);
		// Once charged, the run is closed to both.
		await refundWeb(db, created.runId, 1_000);
		expect(await chargeWeb(db, call)).toBe(false);
		const [row] = await db.select().from(run).where(eq(run.id, created.runId));
		expect(row?.webCost).toBe(5_000);
	});

	it("does not limit web use when credits are off", async () => {
		const userId = await fixtures.user({ credits: 1 });
		const created = await chatFor(userId);
		await claimRun(db, created.runId);
		expect(await chargeWeb(db, { runId: created.runId, userId, attempt: 1, cost: 1_000, limited: false })).toBe(true);
	});

	it("settles a run only once, and a cancelled queued run costs nothing", async () => {
		const userId = await fixtures.user({ credits: 1_000_000 });
		const created = await chatFor(userId);
		const next = await addMessage(db, { userId, chatId: created.chatId, model: "deepseek-flash", content: "More" });
		if (!next.ok) throw new Error(next.reason);
		await cancelRun(db, userId, next.runId);

		await claimRun(db, created.runId, { credits: true });
		await addSandboxCost(db, created.runId, 0, 30_000);
		await finishRun(db, created.runId, { status: "failed", stopReason: "error" });
		await settleRuns(db, { runIds: [created.runId] });
		await settleRuns(db, { runIds: [created.runId] });
		expect(await creditBalance(db, userId)).toBe(1_000_000 - 5_000);
	});

	it("charges a run the sweep gives up on", async () => {
		const userId = await fixtures.user({ credits: 1_000_000 });
		const created = await chatFor(userId);
		await claimRun(db, created.runId, { credits: true });
		await addSandboxCost(db, created.runId, 0, 60_000);
		await db.update(run).set({ heartbeatAt: new Date(Date.now() - 600_000) }).where(eq(run.id, created.runId));
		await sweepStaleRuns(db, { staleMs: 60_000, maxAttempts: 1, runId: created.runId });
		expect(await creditBalance(db, userId)).toBe(1_000_000 - 5_000);
	});

	it("gives free credits once per GitHub account", async () => {
		const githubId = randomInt(1, 2 ** 40);
		const first = await fixtures.user({ credits: 0 });
		expect(await grantFreeCredits(db, { userId: first, githubId, amount: 2_000_000 })).toBe(true);
		expect(await grantFreeCredits(db, { userId: first, githubId, amount: 2_000_000 })).toBe(false);
		const again = await fixtures.user({ credits: 0 });
		expect(await grantFreeCredits(db, { userId: again, githubId, amount: 2_000_000 })).toBe(false);
		expect(await creditBalance(db, first)).toBe(2_000_000);
		expect(await creditBalance(db, again)).toBe(0);
	});

	it("stops giving free credits at the monthly limit, without using up the account's claim", async () => {
		const githubId = randomInt(1, 2 ** 40);
		const userId = await fixtures.user({ credits: 0 });
		const input = { userId, githubId, amount: 2_000_000 };
		expect(await grantFreeCredits(db, { ...input, monthlyLimit: 0 })).toBe(false);
		expect(await hasClaimedFreeCredits(db, githubId)).toBe(false);
		expect(await grantFreeCredits(db, { ...input, monthlyLimit: 1_000_000 })).toBe(true);
		expect(await hasClaimedFreeCredits(db, githubId)).toBe(true);
		expect(await creditBalance(db, userId)).toBe(2_000_000);
	});

	it("tops free credits up to the target once a month, without letting them add up", async () => {
		const { userId, githubId } = await githubUser();
		const march = new Date("2027-03-15T12:00:00Z");
		const april = new Date("2027-04-01T00:00:00Z");
		expect(await grantFreeCredits(db, { userId, githubId, amount: 2_000_000, at: march })).toBe(true);
		expect(await creditBalance(db, userId)).toBe(2_000_000);
		// The welcome grant was March's top-up.
		expect(await topUpFreeCredits(db, { userId, githubId, target: 2_000_000, at: march })).toBeNull();

		await addCredits(db, { userId, amount: -500_000, kind: "grant", note: "spent" });
		expect(await topUpFreeCredits(db, { userId, githubId, target: 2_000_000, at: april })).toBe(500_000);
		expect(await creditBalance(db, userId)).toBe(2_000_000);
		expect(await topUpFreeCredits(db, { userId, githubId, target: 2_000_000, at: april })).toBeNull();

		// Unused credits do not add up: a full balance gets nothing, but the month is used.
		const may = new Date("2027-05-02T00:00:00Z");
		expect(await topUpFreeCredits(db, { userId, githubId, target: 2_000_000, at: may })).toBe(0);
		expect(await creditBalance(db, userId)).toBe(2_000_000);
	});

	it("counts what working runs have used when topping up", async () => {
		const { userId, githubId } = await githubUser();
		await addCredits(db, { userId, amount: 100_000, kind: "grant" });
		const created = await chatFor(userId);
		await claimRun(db, created.runId, { credits: true });
		await addSandboxCost(db, created.runId, 0, 120_000);
		// 2 minutes of machine time (10,000) are owed, so 1,910,000 brings it to 2,000,000 spendable.
		expect(await topUpFreeCredits(db, { userId, githubId, target: 2_000_000, at: new Date("2027-06-10") })).toBe(1_910_000);
		expect(await availableCredits(db, userId)).toBe(2_000_000);
	});

	it("does not give a month's top-up again to an account that signed up again", async () => {
		const first = await githubUser();
		const at = new Date("2027-07-05");
		expect(await topUpFreeCredits(db, { ...first, target: 2_000_000, at })).toBe(2_000_000);
		const again = await fixtures.user({ credits: 0 });
		expect(await topUpFreeCredits(db, { userId: again, githubId: first.githubId, target: 2_000_000, at })).toBeNull();
		expect(await creditBalance(db, again)).toBe(0);
	});

	it("tops up every claimed GitHub account once a month, and nobody else", async () => {
		const claimed = await githubUser();
		const unclaimed = await githubUser();
		const at = new Date("2027-08-01T00:05:00Z");
		expect(await grantFreeCredits(db, { ...claimed, amount: 2_000_000, at: new Date("2027-07-20") })).toBe(true);
		await addCredits(db, { userId: claimed.userId, amount: -2_000_000, kind: "grant", note: "spent" });

		await topUpAllFreeCredits(db, { target: 2_000_000, at });
		expect(await creditBalance(db, claimed.userId)).toBe(2_000_000);
		expect(await creditBalance(db, unclaimed.userId)).toBe(0);
		// Running it again in the same month changes nothing.
		await topUpAllFreeCredits(db, { target: 2_000_000, at });
		expect(await creditBalance(db, claimed.userId)).toBe(2_000_000);
	});

	it("names the month in UTC", () => {
		expect(monthOf(new Date("2027-01-31T23:59:59Z"))).toBe("2027-01-01");
		expect(monthOf(new Date("2027-12-01T00:00:00Z"))).toBe("2027-12-01");
	});

	it("adds granted credits, and lists balances and entries", async () => {
		const userId = await fixtures.user({ credits: 0 });
		await addCredits(db, { userId, amount: 300_000, kind: "grant", note: "Thanks" });
		await addCredits(db, { userId, amount: 0, kind: "grant" });
		expect(await creditBalance(db, userId)).toBe(300_000);
		const listed = (await listUsersWithCredits(db)).find((row) => row.id === userId);
		expect(listed?.balance).toBe(300_000);
		expect((await listCreditEntries(db, userId)).map((entry) => entry.amount)).toEqual([300_000]);
	});
});

async function githubUser(options: { verified?: boolean } = {}) {
	const userId = await fixtures.user({ credits: 0 });
	const githubId = randomInt(1, 2 ** 40);
	await db.update(user).set({ emailVerified: options.verified ?? true }).where(eq(user.id, userId));
	await db.insert(account).values({ id: `acc-${userId}`, userId, providerId: "github", accountId: String(githubId) });
	const [row] = await db.select().from(user).where(eq(user.id, userId));
	if (!row) throw new Error("user missing");
	return { userId, githubId, email: row.email };
}

describe("invites", () => {
	it("lets in a GitHub account or a verified email that was invited", async () => {
		const byId = await githubUser();
		expect(await githubIdOf(db, byId.userId)).toBe(byId.githubId);
		expect(await isInvited(db, { githubId: byId.githubId, email: byId.email, emailVerified: true })).toBe(false);
		await addInvite(db, { githubId: byId.githubId, githubLogin: "octo" });
		expect(await isInvited(db, { githubId: byId.githubId, email: byId.email, emailVerified: true })).toBe(true);

		const byEmail = await githubUser();
		await addInvite(db, { email: byEmail.email.toUpperCase() });
		expect(await isInvited(db, { githubId: byEmail.githubId, email: byEmail.email, emailVerified: true })).toBe(true);
		expect(await isInvited(db, { githubId: byEmail.githubId, email: byEmail.email, emailVerified: false })).toBe(false);
	});

	it("signs out people whose invite is revoked", async () => {
		const person = await githubUser();
		await addInvite(db, { githubId: person.githubId, githubLogin: "octo" });
		await db.insert(session).values({
			id: `s-${person.userId}`,
			token: `t-${person.userId}`,
			userId: person.userId,
			expiresAt: new Date(Date.now() + 60_000),
		});
		const [row] = await db.select().from(account).where(eq(account.userId, person.userId));
		const invites = await db.query.invite.findMany();
		const mine = invites.find((entry) => entry.githubId === person.githubId);
		expect(row && mine).toBeTruthy();
		expect(await revokeInvite(db, mine!.id)).toBe(true);
		expect(await db.select().from(session).where(eq(session.userId, person.userId))).toEqual([]);
		expect(await isInvited(db, { githubId: person.githubId, email: person.email, emailVerified: true })).toBe(false);

		await addInvite(db, { githubId: person.githubId, githubLogin: "octo" });
		expect(await isInvited(db, { githubId: person.githubId, email: person.email, emailVerified: true })).toBe(true);
	});

	it("lists invites and the waitlist", async () => {
		await expect(listInvites(db)).resolves.toBeInstanceOf(Array);
		await expect(listWaitlist(db)).resolves.toBeInstanceOf(Array);
	});

	it("removes an uninvited user only if they never had a session", async () => {
		const stranger = await githubUser();
		await deleteUninvitedUser(db, stranger.userId);
		expect(await db.select().from(user).where(eq(user.id, stranger.userId))).toEqual([]);
	});
});
