import { errorStatus, splitRepo } from "@prefill/pulls";

const MAX_PATHS = 20_000;
/** Bigger files are not opened in the browser. */
export const MAX_FILE_BYTES = 500_000;
const SKILL = /^\.(?:agents|claude)\/skills\/(?:.*\/)?([^/]+)\/SKILL\.md$/;

export type FileList = {
	/** Folders end with `/`. */
	files: string[];
	/** Folder names of the repository's skills, usable as commands. */
	skills: string[];
	/** Skills added to the project, also usable as commands. A repository's skill of a name wins. */
	addedSkills?: string[];
	/** The repository has more paths than are listed. */
	partial: boolean;
	/** Each file's content ID and size in bytes. The ID changes only when the content does. */
	blobs: Record<string, [id: string, size: number]>;
};

export type FileContent =
	| { state: "ok"; text: string }
	| { state: "too_large" | "binary" | "missing" | "not_file" };

type Content = { type: string; size: number; content?: string };

export type ContentClient = {
	repos: {
		getContent(params: { owner: string; repo: string; path: string; ref: string }): Promise<{
			data: unknown;
		}>;
	};
};

export type FileClient = {
	git: {
		getTree(params: { owner: string; repo: string; tree_sha: string; recursive: "1" }): Promise<{
			data: { tree: { path?: string; type?: string; sha?: string; size?: number }[]; truncated?: boolean };
		}>;
	};
};

export async function listFiles(client: FileClient, fullName: string, branch: string): Promise<FileList> {
	const { data } = await client.git.getTree({ ...splitRepo(fullName), tree_sha: branch, recursive: "1" });
	const found = new Map<string, [string, number]>();
	const paths = data.tree.flatMap(({ path, type, sha, size }) => {
		if (!path || path.split("/").includes("node_modules")) return [];
		if (type === "blob") {
			if (sha) found.set(path, [sha.slice(0, 12), size ?? 0]);
			return [path];
		}
		return type === "tree" ? [`${path}/`] : [];
	});
	const skills = paths.flatMap((path) => SKILL.exec(path)?.[1] ?? []);
	const files = paths.slice(0, MAX_PATHS);
	return {
		files,
		blobs: Object.fromEntries(
			files.flatMap((path) => {
				const blob = found.get(path);
				return blob ? [[path, blob]] : [];
			}),
		),
		skills: [...new Set(skills)],
		partial: Boolean(data.truncated) || paths.length > MAX_PATHS,
	};
}

// GitHub sends bytes, whatever they are. Text is whatever decodes as UTF-8 with no null byte.
function decodeText(bytes: Uint8Array) {
	if (bytes.includes(0)) return null;
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return null;
	}
}

/** One file of a branch. A path the branch does not have is `missing`, not an error. */
export async function readFile(
	client: ContentClient,
	fullName: string,
	branch: string,
	path: string,
): Promise<FileContent> {
	let data: unknown;
	try {
		({ data } = await client.repos.getContent({ ...splitRepo(fullName), path, ref: branch }));
	} catch (error) {
		if (errorStatus(error) === 404) return { state: "missing" };
		// GitHub refuses files over 100 MB outright.
		if (errorStatus(error) === 403 && /too.?large/i.test(String(error))) return { state: "too_large" };
		throw error;
	}
	// A folder comes back as a list. Symbolic links and submodules have their own types.
	if (Array.isArray(data)) return { state: "not_file" };
	const file = data as Content;
	if (file.type !== "file") return { state: "not_file" };
	if (file.size > MAX_FILE_BYTES) return { state: "too_large" };
	const text = decodeText(Buffer.from(file.content ?? "", "base64"));
	return text === null ? { state: "binary" } : { state: "ok", text };
}
