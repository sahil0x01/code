import "server-only";
import { githubIdOf, linkInstallation } from "@prefill/db";
import { findAccountInstallation } from "@/lib/github-app";
import { ownInstallationRow } from "@/lib/own-installation";
import { db } from "@/server/db";

/**
 * Links the app's installation on the user's own GitHub account when the installation
 * webhook could not: the install was made before this Prefill account existed (for example
 * after deleting the account and signing up again), so GitHub never sends "created" again.
 * True when an installation was linked now.
 */
export async function linkOwnInstallation(userId: string) {
	const githubId = await githubIdOf(db, userId);
	if (githubId === null) return false;
	const row = ownInstallationRow(await findAccountInstallation(githubId), githubId, userId);
	return row ? linkInstallation(db, row) : false;
}
