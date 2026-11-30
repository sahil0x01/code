import { errorStatus } from "@nullfuse/connectors/pulls";
import { z } from "zod";
import type { FileContent, FileList } from "./file-source";

type Project = { fullName: string; installationId: number | null; defaultBranch: string };

type Access = {
	getProject(userId: string, projectId: string): Promise<Project | null>;
};

export type FileDeps = Access & {
	listFiles(installationId: number, fullName: string, branch: string): Promise<FileList>;
};

export type ReadDeps = Access & {
	readFile(installationId: number, fullName: string, branch: string, path: string): Promise<FileContent>;
};

/** `branch` is the one that was listed, which is not always the one asked for. */
export type FileListResponse = FileList & { branch: string };

export type FileResponse = FileContent & { url: string };

const branchName = z.string().min(1).max(250).nullable();

// Only a plain path inside the repository. `.` and `..` must never reach the GitHub URL.
const filePath = z
	.string()
	.min(1)
	.max(4096)
	.refine((path) => path.split("/").every((part) => !["", ".", ".."].includes(part)));

function json(body: FileListResponse | FileResponse | { error: string }, status = 200, cache = "no-store") {
	return Response.json(body, { status, headers: { "Cache-Control": cache } });
}

const notFound = () => json({ error: "That project was not found." }, 404);

/** The project, only for its signed-in owner and while it is connected. */
async function openProject(deps: Access, userId: string | undefined, projectId: string) {
	if (!userId) return json({ error: "Sign in again." }, 401);
	if (!z.uuid().safeParse(projectId).success) return notFound();
	const project = await deps.getProject(userId, projectId);
	if (!project) return notFound();
	const { installationId } = project;
	if (installationId === null) {
		return json({ error: "This project is disconnected from GitHub. Reconnect it to read its files." }, 409);
	}
	return { ...project, installationId };
}

/** The paths of a branch, falling back to the default one while a chat's branch does not exist yet. */
export async function handleFiles(
	deps: FileDeps,
	input: { userId: string | undefined; projectId: string; branch: string | null },
) {
	const project = await openProject(deps, input.userId, input.projectId);
	if (project instanceof Response) return project;
	const branch = branchName.safeParse(input.branch);
	if (!branch.success) return notFound();
	const { installationId, fullName, defaultBranch } = project;
	const list = async (name: string) =>
		json(
			{ ...(await deps.listFiles(installationId, fullName, name)), branch: name },
			200,
			"private, max-age=60",
		);

	try {
		const wanted = branch.data ?? defaultBranch;
		try {
			return await list(wanted);
		} catch (error) {
			if (errorStatus(error) !== 404 || wanted === defaultBranch) throw error;
			return await list(defaultBranch);
		}
	} catch (error) {
		// GitHub answers 409 for a repository with no commits.
		if (errorStatus(error) === 409) {
			return json({ files: [], skills: [], partial: false, blobs: {}, branch: defaultBranch });
		}
		console.error("list files failed", errorStatus(error) ?? error);
		return json({ error: "GitHub didn't return the files." }, 502);
	}
}

/**
 * One file. There is no branch fallback here: the caller asks for the branch the list came
 * from, so a file deleted on that branch is never shown from another one.
 */
export async function handleFile(
	deps: ReadDeps,
	input: { userId: string | undefined; projectId: string; branch: string | null; path: string | null },
) {
	const project = await openProject(deps, input.userId, input.projectId);
	if (project instanceof Response) return project;
	const branch = branchName.safeParse(input.branch);
	const path = filePath.safeParse(input.path);
	if (!branch.success || !path.success) return json({ error: "That file was not found." }, 404);
	const { installationId, fullName, defaultBranch } = project;
	const ref = branch.data ?? defaultBranch;

	try {
		const file = await deps.readFile(installationId, fullName, ref, path.data);
		const encoded = [ref, path.data].join("/").split("/").map(encodeURIComponent).join("/");
		return json({ ...file, url: `https://github.com/${fullName}/blob/${encoded}` });
	} catch (error) {
		console.error("read file failed", errorStatus(error) ?? error);
		return json({ error: "GitHub didn't return the file." }, 502);
	}
}
