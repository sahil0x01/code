import { z } from "zod";

export const newRepoSchema = z.object({
	installationId: z.coerce.number().int().positive(),
	// GitHub silently renames anything else, so it is refused here instead.
	name: z
		.string()
		.trim()
		.min(1, "Give the repository a name.")
		.max(100, "A name can be up to 100 characters.")
		.regex(/^[A-Za-z0-9._-]+$/, "Use letters, digits, hyphens, underscores and dots.")
		.refine((name) => name !== "." && name !== ".." && !/\.git$/i.test(name), "GitHub does not allow that name."),
	description: z.string().trim().max(350, "A description can be up to 350 characters."),
	visibility: z.enum(["private", "public"]),
});

export function canCreateRepos(permissions: object) {
	return (permissions as Record<string, string | undefined>).repository_creation === "write";
}

/** Why GitHub refused, in words the person can act on. */
export function createRepoError(error: unknown, account: string, name: string) {
	const status = (error as { status?: number } | null)?.status;
	const message = error instanceof Error ? error.message : "";

	if (status === 422 && /already exists/i.test(message)) {
		return `${account} already has a repository called ${name}.`;
	}
	if (status === 422) return `GitHub did not accept that repository. Try another name.`;
	if (status === 403 || status === 404) {
		return `GitHub did not let the app create a repository on ${account}. Create it on GitHub, then add it here.`;
	}
	return "Something went wrong. Check on GitHub whether the repository was created, then try again.";
}
