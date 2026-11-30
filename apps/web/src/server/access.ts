import "server-only";
import { deleteUninvitedUser, fromCredits, grantFreeCredits, isInvited, signInIdentity } from "@nullfuse/db";
import { APIError } from "better-auth/api";
import { env } from "@/env";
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

/** Runs before every new session. Lets in admins and invited people, and gives first-timers their free credits. */
export async function admit(userId: string) {
	const who = await signInIdentity(db, userId);
	const allowed =
		who !== null && (isAdminGithubId(who.githubId) || !env.INVITE_ONLY || (await isInvited(db, who)));
	if (!allowed) {
		await deleteUninvitedUser(db, userId);
		throw new APIError("FORBIDDEN", { code: NOT_INVITED, message: "Prefill Code is invite-only for now." });
	}
	await grantFreeCredits(db, { userId, githubId: who.githubId, amount: fromCredits(freeCredits) });
}
