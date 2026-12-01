import "server-only";
import {
	deleteUninvitedUser,
	fromCredits,
	grantFreeCredits,
	hasClaimedFreeCredits,
	isInvited,
	signInIdentity,
	topUpFreeCredits,
} from "@prefill/db";
import { APIError } from "better-auth/api";
import { env } from "@/env";
import { githubAccountCreatedAt, isOldEnough } from "@/lib/github-account";
import { freeCredits } from "@/lib/pricing";
import { db } from "@/server/db";

const admins = new Set(
	(env.ADMIN_GITHUB_IDS ?? "")
		.split(",")
		.map((id) => Number(id.trim()))
		.filter((id) => Number.isSafeInteger(id) && id > 0),
);

export const isAdminGithubId = (githubId: number | null) => githubId !== null && admins.has(githubId);

export const NOT_INVITED = "not_invited";

/**
 * Admins and invited people always get free credits. Others only with an old enough GitHub
 * account, while this month's grants last. Refused ones are tried again at their next sign-in.
 * An account that already has them gets this month's top-up (the worker also gives it daily).
 */
async function welcome(userId: string, githubId: number, trusted: boolean) {
	if (await hasClaimedFreeCredits(db, githubId)) {
		await topUpFreeCredits(db, { userId, githubId, target: fromCredits(freeCredits) });
		return;
	}
	if (!trusted) {
		const createdAt = await githubAccountCreatedAt(githubId, {
			clientId: env.GITHUB_CLIENT_ID,
			clientSecret: env.GITHUB_CLIENT_SECRET,
		});
		if (!createdAt || !isOldEnough(createdAt, env.FREE_CREDITS_MIN_ACCOUNT_DAYS)) return;
	}
	await grantFreeCredits(db, {
		userId,
		githubId,
		amount: fromCredits(freeCredits),
		monthlyLimit: trusted ? undefined : env.FREE_CREDITS_PER_MONTH,
	});
}

/** Runs before every new session. Lets in admins and invited people, and gives first-timers their free credits. */
export async function admit(userId: string) {
	const who = await signInIdentity(db, userId);
	const trusted = who !== null && (isAdminGithubId(who.githubId) || (await isInvited(db, who)));
	if (!who || (env.INVITE_ONLY && !trusted)) {
		await deleteUninvitedUser(db, userId);
		throw new APIError("FORBIDDEN", { code: NOT_INVITED, message: "Prefill Code is invite-only for now." });
	}
	await welcome(userId, who.githubId, trusted);
}
