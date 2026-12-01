import { z } from "zod";

const found = z.object({
	id: z.number(),
	account: z.object({ id: z.number(), login: z.string(), type: z.string() }),
	repository_selection: z.enum(["all", "selected"]),
	permissions: z.record(z.string(), z.string()).default({}),
	suspended_at: z.string().nullable().default(null),
});

/**
 * The row to save for the app's installation on someone's personal GitHub account, or null
 * when GitHub's answer is not that. Matched by account id, because a login can be given up
 * and taken by someone else. Organizations are left out: the sign-in token cannot show
 * whether the user may manage the organization.
 */
export function ownInstallationRow(answer: unknown, githubId: number, userId: string) {
	const parsed = found.safeParse(answer);
	if (!parsed.success) return null;
	const inst = parsed.data;
	if (inst.account.type !== "User" || inst.account.id !== githubId) return null;
	return {
		id: inst.id,
		userId,
		accountId: inst.account.id,
		accountLogin: inst.account.login,
		accountType: "User" as const,
		repositorySelection: inst.repository_selection,
		permissions: inst.permissions,
		suspendedAt: inst.suspended_at ? new Date(inst.suspended_at) : null,
	};
}
