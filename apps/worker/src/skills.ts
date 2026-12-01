import { createAppAuth } from "@octokit/auth-app";
import { fetchSkill, searchSkills } from "@prefill/agent/skill-source";
import type { RunnerDeps } from "@prefill/runner";
import { Octokit } from "octokit";

/**
 * skills.sh search, and skills checked on GitHub with a token that can only read: the project's
 * repository is named because a token must name one, and public repositories are readable anyway.
 */
export function createSkillDirectory(options: { appId: string; privateKeyBase64: string }) {
	const auth = createAppAuth({
		appId: options.appId,
		privateKey: Buffer.from(options.privateKeyBase64, "base64").toString("utf8"),
	});
	const directory: NonNullable<RunnerDeps["skillDirectory"]> = {
		search: (query, signal) => searchSkills(query, signal ? { signal } : {}),
		async look(project, source) {
			const { token } = await auth({
				type: "installation",
				installationId: project.installationId,
				repositoryNames: [project.fullName.split("/")[1] ?? ""],
				permissions: { contents: "read" },
			});
			return fetchSkill(new Octokit({ auth: token }).rest, source);
		},
	};
	return directory;
}
