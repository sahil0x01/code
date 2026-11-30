import { getProjectForUser } from "@nullfuse/db";
import type { NextRequest } from "next/server";
import { handleFile } from "@/lib/file-handler";
import { readFile } from "@/lib/file-source";
import { getInstallationOctokit } from "@/lib/github-app";
import { db } from "@/server/db";
import { getSession } from "@/server/session";

export async function GET(request: NextRequest, context: RouteContext<"/api/projects/[id]/file">) {
	const session = await getSession();
	const { id } = await context.params;
	const query = request.nextUrl.searchParams;

	return handleFile(
		{
			getProject: (userId, projectId) => getProjectForUser(db, userId, projectId),
			readFile: async (installationId, fullName, branch, path) =>
				readFile((await getInstallationOctokit(installationId)).rest, fullName, branch, path),
		},
		{ userId: session?.user.id, projectId: id, branch: query.get("branch"), path: query.get("path") },
	);
}
