import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "./index";
import { type CreditKind, creditEntry, freeCreditClaim, run, user } from "./schema";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Conn = Db | Tx;

/** All amounts are in millionths of a dollar. One credit is a cent. */
export const MICROS_PER_CREDIT = 10_000;
export const MODEL_MARKUP = 1.2;
// $0.30 an hour for the sandbox and the worker together, billed by the minute.
export const RUNTIME_PER_MINUTE = 5_000;
// Runtime set aside when a run starts: 30 minutes. A longer run may go a little below zero.
export const RUNTIME_HOLD = 30 * RUNTIME_PER_MINUTE;

export const toCredits = (micros: number) => micros / MICROS_PER_CREDIT;
export const fromCredits = (credits: number) => Math.round(credits * MICROS_PER_CREDIT);

/** What a run costs its user so far. Runs on the user's own model pay only for runtime. */
export const runCharge = sql<number>`(
	case when ${run.model} like 'own:%' then 0 else ceil(${run.modelCost} * ${sql.raw(String(MODEL_MARKUP))}) end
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

/** Charges not yet written down: finished runs waiting to be settled, and the holds of running ones. */
export async function pendingCharges(db: Conn, userId: string, exceptRunId?: string) {
	const [row] = await db
		.select({ total: sql<number>`coalesce(sum(greatest(${runCharge}, ${run.creditHold})), 0)::float8` })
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

/** Locks the user's credits, so two holds cannot both spend the same balance. */
export async function lockCredits(tx: Tx, userId: string) {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`credits:${userId}`}))`);
}

export async function addCredits(
	db: Conn,
	input: { userId: string; amount: number; kind: Exclude<CreditKind, "run">; note?: string },
) {
	await db.insert(creditEntry).values(input);
}

/** Free credits go to a GitHub account once, even if it deletes its account and signs up again. */
export function grantFreeCredits(db: Db, input: { userId: string; githubId: number; amount: number }) {
	return db.transaction(async (tx) => {
		const claimed = await tx
			.insert(freeCreditClaim)
			.values({ githubId: input.githubId })
			.onConflictDoNothing()
			.returning({ githubId: freeCreditClaim.githubId });
		if (claimed.length === 0) return false;
		await addCredits(tx, { userId: input.userId, amount: input.amount, kind: "free", note: "Welcome credits" });
		return true;
	});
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
