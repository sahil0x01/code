import "server-only";
import { githubIdOf } from "@nullfuse/db";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/server/db";
import { isAdminGithubId } from "@/server/access";
import { requireSession } from "@/server/session";

export const isAdmin = cache(async (userId: string) => isAdminGithubId(await githubIdOf(db, userId)));

/** The admin page does not exist for anyone else. */
export async function requireAdmin() {
	const session = await requireSession();
	if (!(await isAdmin(session.user.id))) notFound();
	return session;
}
