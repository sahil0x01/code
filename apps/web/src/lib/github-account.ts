import { z } from "zod";

const account = z.object({ created_at: z.coerce.date() });

/**
 * When a GitHub account was made, or null when GitHub did not say. The app's own id and secret
 * get a far higher request limit than an anonymous call.
 */
export async function githubAccountCreatedAt(
	githubId: number,
	app: { clientId: string; clientSecret: string },
	fetcher: typeof fetch = fetch,
) {
	try {
		const response = await fetcher(`https://api.github.com/user/${githubId}`, {
			headers: {
				accept: "application/vnd.github+json",
				authorization: `Basic ${Buffer.from(`${app.clientId}:${app.clientSecret}`).toString("base64")}`,
				"user-agent": "prefill-code",
			},
			signal: AbortSignal.timeout(5000),
		});
		if (!response.ok) return null;
		return account.parse(await response.json()).created_at;
	} catch {
		return null;
	}
}

export const isOldEnough = (createdAt: Date, minDays: number, now = new Date()) =>
	now.getTime() - createdAt.getTime() >= minDays * 24 * 60 * 60_000;
