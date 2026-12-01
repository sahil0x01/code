import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "./index";
import { account, type CreditKind, creditEntry, freeCreditClaim, freeCreditTopUp, run, user } from "./schema";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

/** All amounts are in millionths of a dollar. One credit is a cent. */
export const MICROS_PER_CREDIT = 10_000;
export const MODEL_MARKUP = 1.2;
// $0.30 an hour for the sandbox and the worker together, billed by the minute.
export const RUNTIME_PER_MINUTE = 5_000;

/**
 * Free credits each month while we test. A spendable balance below this is brought back up
 * to it once a month; unused credits do not add up.
 */
export const MONTHLY_FREE_CREDITS = 200;

export const toCredits = (micros: number) => micros / MICROS_PER_CREDIT;
export const fromCredits = (credits: number) => Math.round(credits * MICROS_PER_CREDIT);

/** What a run costs its user so far. Runs on the user's own model do not pay us for the model. */
export const runCharge = sql<number>`(
	case when ${run.model} like 'own:%' then 0 else ceil(${run.modelCost} * ${sql.raw(String(MODEL_MARKUP))}) end
	+ ceil(${run.webCost} * ${sql.raw(String(MODEL_MARKUP))})
	+ case when ${run.sandboxMs} > 0 then greatest(1, ceil(${run.sandboxMs} / 60000.0)) * ${sql.raw(String(RUNTIME_PER_MINUTE))} else 0 end
)::bigint`;

const unsettled = (userId: string) =>
	and(
		eq(run.userId, userId),
		sql`not exists (select 1 from ${creditEntry} where ${creditEntry.runId} = ${run.id})`,
	);

export async function creditBalance(db: Conn, userId: string) {
	const [row] = await db
		.select({ total: sql<number>`coalesce(sum(${creditEntry.amount}), 0)::float8` })
		.from(creditEntry)
		.where(eq(creditEntry.userId, userId));
	return row?.total ?? 0;
}

/** Charges not yet written down: what working runs have used so far, and finished runs waiting to be settled. */
export async function pendingCharges(db: Conn, userId: string, exceptRunId?: string) {
	const [row] = await db
		.select({ total: sql<number>`coalesce(sum(${runCharge}), 0)::float8` })
		.from(run)
		.where(and(unsettled(userId), exceptRunId ? sql`${run.id} <> ${exceptRunId}` : undefined));
	return row?.total ?? 0;
}

/** What the user may still spend. */
export async function availableCredits(db: Conn, userId: string, exceptRunId?: string) {
	return (await creditBalance(db, userId)) - (await pendingCharges(db, userId, exceptRunId));
}

/** Turns finished runs into ledger rows. Safe to call any number of times. */
export async function settleRuns(db: Conn, where: { runIds: string[] } | "all") {
	if (where !== "all" && where.runIds.length === 0) return 0;
	const rows = await db.execute(sql`
		insert into ${creditEntry} (user_id, amount, kind, run_id)
		select ${run.userId}, -${runCharge}, 'run', ${run.id}
		from ${run}
		where ${run.status} in ('succeeded', 'failed', 'cancelled')
			and ${run.startedAt} is not null
			${where === "all" ? sql`` : sql`and ${run.id} in ${where.runIds}`}
		on conflict (run_id) do nothing
	`);
	return rows.rowCount ?? 0;
}

/** Locks the user's credits, so two charges cannot both spend the same balance. */
export async function lockCredits(tx: Tx, userId: string) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`credits:${userId}`}))`);
}

/**
 * Adds the price of a web search or page read to a running run, before the call is made.
 * False when the run has moved on, or when `limited` and the user's credits cannot cover it.
 */
export function chargeWeb(
	db: Db,
	input: { runId: string; userId: string; attempt: number; cost: number; limited: boolean },
) {
	const { runId, userId, attempt, cost } = input;
	return db.transaction(async (tx) => {
		const mine = and(eq(run.id, runId), eq(run.status, "running"), eq(run.attempts, attempt));
		// Run first, then credits: the same order as a claim.
		const [current] = await tx.select({ webCost: run.webCost }).from(run).where(mine).for("update");
		if (!current) return false;
		if (input.limited) {
			await lockCredits(tx, userId);
			const [row] = await tx.select({ charge: runCharge }).from(run).where(eq(run.id, runId));
			const left = (await availableCredits(tx, userId, runId)) - Number(row?.charge ?? 0);
			const more =
				Math.ceil((current.webCost + cost) * MODEL_MARKUP) - Math.ceil(current.webCost * MODEL_MARKUP);
			if (left < more) return false;
		}
		await tx
			.update(run)
			.set({ webCost: current.webCost + cost, updatedAt: new Date() })
			.where(mine);
		return true;
	});
}

/** Takes back the price of a call that failed. Does nothing once the run has been charged. */
export async function refundWeb(db: Db, runId: string, cost: number) {
	await db
		.update(run)
		.set({ webCost: sql`greatest(${run.webCost} - ${cost}, 0)` })
		.where(
			and(eq(run.id, runId), sql`not exists (select 1 from ${creditEntry} where ${creditEntry.runId} = ${run.id})`),
		);
}

export async function addCredits(
	db: Conn,
	input: { userId: string; amount: number; kind: Exclude<CreditKind, "run">; note?: string },
) {
	await db.insert(creditEntry).values(input);
}

export async function hasClaimedFreeCredits(db: Conn, githubId: number) {
	const [row] = await db
		.select({ githubId: freeCreditClaim.githubId })
		.from(freeCreditClaim)
		.where(eq(freeCreditClaim.githubId, githubId));
	return Boolean(row);
}

/** The first day of the month (UTC) that `at` falls in, as YYYY-MM-01. */
export function monthOf(at: Date) {
	return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/**
 * Brings the user's spendable credits up to `target`, once per GitHub account per month.
 * Returns what was added (0 when they already had enough), or null when this month's
 * top-up was already given.
 */
async function topUp(tx: Tx, input: { userId: string; githubId: number; target: number; at: Date; note: string }) {
	const marked = await tx
		.insert(freeCreditTopUp)
		.values({ githubId: input.githubId, month: monthOf(input.at) })
		.onConflictDoNothing()
		.returning({ githubId: freeCreditTopUp.githubId });
	if (marked.length === 0) return null;
	await lockCredits(tx, input.userId);
	const amount = Math.max(0, input.target - (await availableCredits(tx, input.userId)));
	if (amount > 0) await addCredits(tx, { userId: input.userId, amount, kind: "free", note: input.note });
	return amount;
}

const monthNote = (at: Date) =>
	`Free credits for ${at.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}`;

/**
 * The first free credits for a GitHub account: claims the account (once ever, even if it
 * deletes its account and signs up again) and gives this month's top-up.
 * With `monthlyLimit`, none are given once that many accounts were claimed this month (UTC).
 */
export function grantFreeCredits(
	db: Db,
	input: { userId: string; githubId: number; amount: number; monthlyLimit?: number; at?: Date },
) {
	return db.transaction(async (tx) => {
		if (input.monthlyLimit !== undefined) {
			// One grant at a time, so sign-ups arriving together cannot pass the limit.
			await tx.execute(sql`select pg_advisory_xact_lock(hashtext('free-credits'))`);
			const [row] = await tx
				.select({ total: sql<number>`count(*)::int` })
				.from(freeCreditClaim)
				.where(sql`${freeCreditClaim.createdAt} >= date_trunc('month', now(), 'UTC')`);
			if ((row?.total ?? 0) >= input.monthlyLimit) return false;
		}
		const claimed = await tx
			.insert(freeCreditClaim)
			.values({ githubId: input.githubId })
			.onConflictDoNothing()
			.returning({ githubId: freeCreditClaim.githubId });
		if (claimed.length === 0) return false;
		await topUp(tx, {
			userId: input.userId,
			githubId: input.githubId,
			target: input.amount,
			at: input.at ?? new Date(),
			note: "Welcome credits",
		});
		return true;
	});
}

/** This month's top-up for one claimed GitHub account. See `topUp`. */
export function topUpFreeCredits(db: Db, input: { userId: string; githubId: number; target: number; at?: Date }) {
	const at = input.at ?? new Date();
	return db.transaction((tx) => topUp(tx, { ...input, at, note: monthNote(at) }));
}

/**
 * This month's top-up for every user whose GitHub account has claimed free credits.
 * Safe to run any number of times; returns how many users got credits.
 */
export async function topUpAllFreeCredits(db: Db, input: { target: number; at?: Date }) {
	const at = input.at ?? new Date();
	const rows = await db
		.select({ userId: account.userId, githubId: freeCreditClaim.githubId })
		.from(account)
		.innerJoin(freeCreditClaim, sql`${freeCreditClaim.githubId}::text = ${account.accountId}`)
		.where(
			and(
				eq(account.providerId, "github"),
				sql`not exists (select 1 from ${freeCreditTopUp} where ${freeCreditTopUp.githubId} = ${freeCreditClaim.githubId} and ${freeCreditTopUp.month} = ${monthOf(at)})`,
			),
		);
	let given = 0;
	for (const row of rows) {
		const amount = await topUpFreeCredits(db, { ...row, target: input.target, at });
		if (amount) given++;
	}
	return given;
}

export function listCreditEntries(db: Db, userId: string, limit = 50) {
	return db
		.select({
			id: creditEntry.id,
			amount: creditEntry.amount,
			kind: creditEntry.kind,
			note: creditEntry.note,
			runId: creditEntry.runId,
			chatId: run.chatId,
			createdAt: creditEntry.createdAt,
		})
		.from(creditEntry)
		.leftJoin(run, eq(creditEntry.runId, run.id))
		.where(and(eq(creditEntry.userId, userId), ne(creditEntry.amount, 0)))
		.orderBy(desc(creditEntry.createdAt))
		.limit(limit);
}

/** Users with their balances, for the admin page. */
export function listUsersWithCredits(db: Db) {
	return db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			createdAt: user.createdAt,
			balance: sql<number>`coalesce((select sum(ce.amount) from credit_entry ce where ce.user_id = "user"."id"), 0)::float8`,
		})
		.from(user)
		.orderBy(desc(user.createdAt));
}
