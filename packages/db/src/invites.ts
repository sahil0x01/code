import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "./index";
import { account, invite, session, user, waitlist } from "./schema";

/** The GitHub account a user signed in with. */
export async function githubIdOf(db: Db, userId: string) {
	const [row] = await db
		.select({ accountId: account.accountId })
		.from(account)
		.where(and(eq(account.userId, userId), eq(account.providerId, "github")));
	const id = Number(row?.accountId);
	return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Who is signing in, as GitHub reported them. */
export async function signInIdentity(db: Db, userId: string) {
	const [row] = await db
		.select({ email: user.email, emailVerified: user.emailVerified })
		.from(user)
		.where(eq(user.id, userId));
	const githubId = await githubIdOf(db, userId);
	return row && githubId !== null ? { githubId, ...row } : null;
}

/** An unrevoked invite for this GitHub account, or for its email when GitHub verified it. */
export async function isInvited(db: Db, input: { githubId: number; email: string; emailVerified: boolean }) {
	const email = input.email.trim().toLowerCase();
	const [row] = await db
		.select({ id: invite.id })
		.from(invite)
		.where(
			and(
				isNull(invite.revokedAt),
				input.emailVerified
					? sql`(${invite.githubId} = ${input.githubId} or ${invite.email} = ${email})`
					: eq(invite.githubId, input.githubId),
			),
		)
		.limit(1);
	return Boolean(row);
}

export type InviteTarget = { githubId: number; githubLogin: string } | { email: string };

/** Adds an invite, or brings back a revoked one. */
export async function addInvite(db: Db, target: InviteTarget) {
	if ("githubId" in target) {
		await db
			.insert(invite)
			.values({ githubId: target.githubId, githubLogin: target.githubLogin })
			.onConflictDoUpdate({
				target: invite.githubId,
				set: { githubLogin: target.githubLogin, revokedAt: null },
			});
		return;
	}
	const email = target.email.trim().toLowerCase();
	await db
		.insert(invite)
		.values({ email })
		.onConflictDoUpdate({ target: invite.email, set: { revokedAt: null } });
}

/** Revokes an invite and signs out everyone it let in. */
export function revokeInvite(db: Db, id: string) {
	return db.transaction(async (tx) => {
		const [revoked] = await tx
			.update(invite)
			.set({ revokedAt: new Date() })
			.where(and(eq(invite.id, id), isNull(invite.revokedAt)))
			.returning({ githubId: invite.githubId, email: invite.email });
		if (!revoked) return false;
		const users = await tx
			.select({ id: user.id })
			.from(user)
			.leftJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "github")))
			.where(
				sql`(${revoked.githubId}::bigint is not null and ${account.accountId} = ${String(revoked.githubId)})
					or (${revoked.email}::text is not null and ${user.email} = ${revoked.email} and ${user.emailVerified})`,
			);
		for (const { id: userId } of users) {
			await tx.delete(session).where(eq(session.userId, userId));
		}
		return true;
	});
}

export function listInvites(db: Db) {
	return db
		.select({
			id: invite.id,
			githubId: invite.githubId,
			githubLogin: invite.githubLogin,
			email: invite.email,
			createdAt: invite.createdAt,
			revokedAt: invite.revokedAt,
		})
		.from(invite)
		.orderBy(desc(invite.createdAt));
}

/** People on the waitlist who have no invite for their email yet. */
export function listWaitlist(db: Db) {
	return db
		.select({ email: waitlist.email, createdAt: waitlist.createdAt })
		.from(waitlist)
		.where(sql`not exists (select 1 from ${invite} where ${invite.email} = ${waitlist.email})`)
		.orderBy(waitlist.createdAt);
}

/** Removes a user who signed in without an invite and never got a session. */
export async function deleteUninvitedUser(db: Db, userId: string) {
	await db
		.delete(user)
		.where(and(eq(user.id, userId), sql`not exists (select 1 from ${session} where ${session.userId} = ${userId})`));
}
