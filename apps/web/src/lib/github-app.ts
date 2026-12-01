import "server-only";
import { App, Octokit } from "octokit";
import { env } from "@/env";

const app = new App({
	appId: env.GITHUB_APP_ID,
	privateKey: Buffer.from(env.GITHUB_APP_PRIVATE_KEY_BASE64, "base64").toString(
		"utf8",
	),
});

export function installUrl() {
	return `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new`;
}

/** What the owner granted, which can be less than the app now asks for. */
export async function installationPermissions(installationId: number) {
	return (await installationDetails(installationId)).permissions;
}

export async function installationDetails(installationId: number) {
	const { data } = await app.octokit.rest.apps.getInstallation({ installation_id: installationId });
	return { permissions: data.permissions, settingsUrl: data.html_url };
}

/**
 * GitHub's answer for the app's installation on this GitHub account, or null when there is
 * none. Searched by account id, which needs only the app's key (a login would need a profile
 * lookup, and logins can change hands). Pages of 100 stop at the first match.
 */
export async function findAccountInstallation(githubId: number) {
	for await (const { data } of app.octokit.paginate.iterator(app.octokit.rest.apps.listInstallations, {
		per_page: 100,
	})) {
		const match = data.find((inst) => inst.account?.id === githubId);
		if (match) return match;
	}
	return null;
}

/**
 * A client with a token made now. A token keeps the permissions it was made with, so a
 * cached one would not see a permission the owner has just accepted.
 */
export async function freshInstallationOctokit(installationId: number) {
	const { data } = await app.octokit.rest.apps.createInstallationAccessToken({
		installation_id: installationId,
	});
	return new Octokit({ auth: data.token });
}

export function getInstallationOctokit(installationId: number) {
	return app.getInstallationOctokit(installationId);
}
