import "server-only";
import { freshInstallationOctokit, getInstallationOctokit } from "@/lib/github-app";

export type InstallationRepo = {
	id: number;
	fullName: string;
	defaultBranch: string;
	isPrivate: boolean;
};

export async function listInstallationRepos(
	installationId: number,
): Promise<InstallationRepo[]> {
	const octokit = await getInstallationOctokit(installationId);
	const repos = await octokit.paginate(
		octokit.rest.apps.listReposAccessibleToInstallation,
		{ per_page: 100 },
	);

	return repos
		.filter((repo) => !repo.archived)
		.map((repo) => ({
			id: repo.id,
			fullName: repo.full_name,
			defaultBranch: repo.default_branch,
			isPrivate: repo.private,
		}))
		.sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/** Creates a repository with a first commit, since a run needs a branch to start from. */
export async function createInstallationRepo(
	account: { installationId: number; login: string; type: "User" | "Organization" },
	repo: { name: string; description: string; isPrivate: boolean },
): Promise<InstallationRepo> {
	const octokit = await freshInstallationOctokit(account.installationId);
	const body = {
		name: repo.name,
		description: repo.description,
		private: repo.isPrivate,
		auto_init: true,
	};
	const { data } =
		account.type === "Organization"
			? await octokit.rest.repos.createInOrg({ org: account.login, ...body })
			: await octokit.rest.repos.createForAuthenticatedUser(body);

	return {
		id: data.id,
		fullName: data.full_name,
		defaultBranch: data.default_branch,
		isPrivate: data.private,
	};
}
