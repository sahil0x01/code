"use server";

import { addCredits, addInvite, fromCredits, listInstallations, revokeInvite } from "@nullfuse/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getInstallationOctokit } from "@/lib/github-app";
import { requireAdmin } from "@/server/admin";
import { db } from "@/server/db";

export type AdminState = { status: "idle" } | { status: "success"; message: string } | { status: "error"; message: string };

const failed = (message: string): AdminState => ({ status: "error", message });
const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

// Through one of the admin's installations when there is one, so the lookup is not limited like an anonymous one.
async function githubAccount(adminId: string, login: string) {
	const [installation] = await listInstallations(db, adminId);
	try {
		const data = installation
			? (await (await getInstallationOctokit(installation.id)).rest.users.getByUsername({ username: login })).data
			: await fetch(`https://api.github.com/users/${encodeURIComponent(login)}`, {
					headers: { accept: "application/vnd.github+json", "user-agent": "prefill-code" },
					signal: AbortSignal.timeout(10_000),
				}).then((response) => {
					if (!response.ok) throw Object.assign(new Error(`GitHub answered ${response.status}`), { status: response.status });
					return response.json();
				});
		return z.object({ id: z.number().int().positive(), login: z.string() }).parse(data);
	} catch (error) {
		if ((error as { status?: number }).status === 404) return null;
		throw error;
	}
}

export async function inviteAction(_previous: AdminState, formData: FormData): Promise<AdminState> {
	const { user } = await requireAdmin();
	const raw = String(formData.get("who") ?? "").trim().replace(/^@/, "");
	if (!raw) return failed("Enter a GitHub username or an email address.");

	try {
		if (raw.includes("@")) {
			const email = z.email().max(254).safeParse(raw.toLowerCase());
			if (!email.success) return failed("That email address does not look right.");
			await addInvite(db, { email: email.data });
			revalidatePath("/dashboard/admin");
			return { status: "success", message: `Invited ${email.data}. They sign in with a GitHub account that has this verified email.` };
		}
		if (!LOGIN.test(raw)) return failed("That is not a GitHub username.");
		const found = await githubAccount(user.id, raw);
		if (!found) return failed(`GitHub has no user called ${raw}.`);
		await addInvite(db, { githubId: found.id, githubLogin: found.login });
		revalidatePath("/dashboard/admin");
		return { status: "success", message: `Invited @${found.login}.` };
	} catch (error) {
		console.error("invite failed", error instanceof Error ? error.message : "unknown");
		return failed("Something went wrong. Try again.");
	}
}

export async function revokeInviteAction(formData: FormData) {
	await requireAdmin();
	const id = z.uuid().safeParse(formData.get("id"));
	if (!id.success) return;
	await revokeInvite(db, id.data);
	revalidatePath("/dashboard/admin");
}

const grantInput = z.object({
	userId: z.string().min(1).max(200),
	credits: z.coerce.number().int().min(-100_000).max(100_000).refine((n) => n !== 0),
	note: z.string().trim().max(200),
});

export async function grantCreditsAction(_previous: AdminState, formData: FormData): Promise<AdminState> {
	const { user } = await requireAdmin();
	const input = grantInput.safeParse({
		userId: formData.get("userId"),
		credits: formData.get("credits"),
		note: formData.get("note") ?? "",
	});
	if (!input.success) return failed("Enter a whole number of credits between -100,000 and 100,000, not 0.");
	try {
		await addCredits(db, {
			userId: input.data.userId,
			amount: fromCredits(input.data.credits),
			kind: "grant",
			note: input.data.note || `Given by ${user.name}`,
		});
	} catch (error) {
		console.error("grant failed", error instanceof Error ? error.message : "unknown");
		return failed("That user was not found.");
	}
	revalidatePath("/dashboard/admin");
	return { status: "success", message: `Added ${input.data.credits} credits.` };
}

export async function inviteWaitlistAction(formData: FormData) {
	await inviteAction({ status: "idle" }, formData);
}
