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
