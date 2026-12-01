// Finds and copies skills from GitHub and skills.sh. It needs nothing of the agent loop, so the
// web app and the worker both use it.
import { parseSkill } from "./skills";

/** A skill as copied from its repository. File contents are base64. */
export type SkillContent = {
	name: string;
	description: string;
	repo: string;
	path: string;
	ref: string | null;
	commitSha: string;
	files: { path: string; content: string }[];
	bytes: number;
};

const errorStatus = (error: unknown) =>
	typeof error === "object" && error !== null && "status" in error ? error.status : undefined;

export const MAX_SKILL_FILES = 100;
export const MAX_SKILL_BYTES = 1_000_000;
/** How many SKILL.md files are opened to find a skill whose folder has another name. */
const MAX_OPENED = 30;
/**
 * What a `/name` command can be (see @prefill/agent/commands). It is also the skill's folder
 * in the sandbox, so it can never point outside it.
 */
const SKILL_NAME = /^[A-Za-z0-9][\w-]{0,63}$/;

/** Where a skill is: a repository, and in it a skill's name or its folder. */
export type SkillSource = {
	repo: string;
	skill?: string;
	path?: string;
	ref?: string;
};

const OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const REPO = "[A-Za-z0-9._-]{1,100}";
const SLUG = "[A-Za-z0-9._-]{1,100}";
const plainPath = (path: string) => path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/**
 * Reads what a person pastes: a skills.sh page, an `npx skills add` command, a GitHub link to
 * a repository or a folder, or `owner/repo/skill`. Null when it is none of those.
 */
export function parseSkillSource(input: string): SkillSource | null {
	let text = input.trim();
	let skill: string | undefined;

	// npx skills add <source> --skill <name>
	const command = /^(?:(?:npx|pnpm dlx|bunx)\s+)?skills\s+add\s+(.+)$/i.exec(text);
	if (command) {
		const words = (command[1] ?? "").split(/\s+/);
		const flag = words.findIndex((word) => word === "--skill" || word === "-s");
		const value = flag >= 0 ? flag + 1 : -1;
		if (flag >= 0) skill = words[value];
		text = words.find((word, index) => !word.startsWith("-") && index !== value) ?? "";
		if (skill !== undefined && !new RegExp(`^${SLUG}$`).test(skill)) return null;
	}

	text = text.replace(/^https?:\/\//i, "").replace(/[?#].*$/, "").replace(/\/+$/, "");

	const site = new RegExp(`^(?:www\\.)?skills\\.sh/(${OWNER})/(${REPO})(?:/(${SLUG}))?$`, "i").exec(text);
	// skills.sh/site/<domain>/... is a skill hosted on a website, not on GitHub.
	if (site?.[1]?.toLowerCase() === "site") return null;
	if (site) return withSkill({ repo: `${site[1]}/${site[2]}`, skill: site[3] }, skill);

	const github = new RegExp(`^(?:www\\.)?github\\.com/(${OWNER})/(${REPO})(?:/tree/([^/]+)(?:/(.+))?)?$`, "i").exec(
		text,
	);
	if (github) {
		const repo = `${github[1]}/${(github[2] ?? "").replace(/\.git$/, "")}`;
		const path = github[4];
		if (path !== undefined && !plainPath(path)) return null;
		return withSkill({ repo, ref: github[3], path }, skill);
	}

	const short = new RegExp(`^(${OWNER})/(${REPO})(?:[/@](${SLUG}))?$`).exec(text);
	if (short) return withSkill({ repo: `${short[1]}/${(short[2] ?? "").replace(/\.git$/, "")}`, skill: short[3] }, skill);
	return null;
}

/** The source without empty fields. A `--skill` flag names the skill over the link. */
function withSkill(source: SkillSource, flag: string | undefined): SkillSource {
	const skill = flag ?? source.skill;
	return {
		repo: source.repo,
		...(skill !== undefined && { skill }),
		...(source.path !== undefined && { path: source.path }),
		...(source.ref !== undefined && { ref: source.ref }),
	};
}

export type SkillClient = {
	repos: {
		getCommit(params: { owner: string; repo: string; ref: string }): Promise<{
			data: { sha: string; commit: { tree: { sha: string } } };
		}>;
	};
	git: {
		getTree(params: { owner: string; repo: string; tree_sha: string; recursive: "1" }): Promise<{
			data: { tree: { path?: string; type?: string; sha?: string; size?: number }[]; truncated?: boolean };
		}>;
		getBlob(params: { owner: string; repo: string; file_sha: string }): Promise<{ data: { content: string } }>;
	};
};

export type FetchSkillResult =
	| { ok: true; skill: SkillContent }
	| { ok: false; reason: "repo_not_found" | "skill_not_found" | "invalid" | "bad_name" | "too_large" }
	| { ok: false; reason: "choose"; names: string[] };

/** Why a skill could not be fetched, in words for the user (or the agent). */
export function skillProblem(result: Exclude<FetchSkillResult, { ok: true }>, repo: string): string {
	switch (result.reason) {
		case "repo_not_found":
			return "GitHub didn't find that repository or branch. Only public repositories, and ones this app can see, work.";
		case "skill_not_found":
			return "That repository has no skill by that name.";
		case "choose":
			return `That repository has several skills. Add one of them, like ${repo}/${result.names[0]}. Skills: ${result.names.join(", ")}.`;
		case "invalid":
			return "That skill's SKILL.md has no name or description at the top.";
		case "bad_name":
			return "That skill's name can only use letters, digits, dashes and underscores.";
		case "too_large":
			return `A skill can have up to ${MAX_SKILL_FILES} files and ${MAX_SKILL_BYTES / 1_000_000} MB.`;
	}
}

type Blob = { path: string; sha: string; size: number };

const folderOf = (file: string) => (file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "");
const baseName = (folder: string) => folder.slice(folder.lastIndexOf("/") + 1);

/** GitHub's API is asked this many things at once. */
const PARALLEL = 8;

/** `work` for every item, a few at a time, in the items' order. */
async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
	const results: R[] = [];
	for (let at = 0; at < items.length; at += PARALLEL) {
		results.push(...(await Promise.all(items.slice(at, at + PARALLEL).map(work))));
	}
	return results;
}

/** Fetches one skill's folder at the commit its branch is on now. */
export async function fetchSkill(client: SkillClient, source: SkillSource): Promise<FetchSkillResult> {
	const [owner = "", repo = ""] = source.repo.split("/");
	let commitSha: string;
	let treeSha: string;
	try {
		const { data } = await client.repos.getCommit({ owner, repo, ref: source.ref ?? "HEAD" });
		commitSha = data.sha;
		treeSha = data.commit.tree.sha;
	} catch (error) {
		// 404 for a repository that is gone or private, 422 for a branch it does not have.
		if (errorStatus(error) === 404 || errorStatus(error) === 422) return { ok: false, reason: "repo_not_found" };
		throw error;
	}

	const { data: tree } = await client.git.getTree({ owner, repo, tree_sha: treeSha, recursive: "1" });
	const blobs: Blob[] = tree.tree.flatMap(({ path, type, sha, size }) =>
		path && type === "blob" && sha && !path.split("/").includes("node_modules") ? [{ path, sha, size: size ?? 0 }] : [],
	);
	const folders = blobs.filter((blob) => /(?:^|\/)SKILL\.md$/.test(blob.path)).map((blob) => folderOf(blob.path));

	// Each file is downloaded once, even when it is read to find the skill and again to copy it.
	const downloads = new Map<string, Promise<string>>();
	const read = async (path: string) => {
		const blob = blobs.find((entry) => entry.path === path);
		if (!blob) return null;
		let download = downloads.get(blob.sha);
		if (!download) {
			download = client.git
				.getBlob({ owner, repo, file_sha: blob.sha })
				.then(({ data }) => data.content.replace(/\s+/g, ""));
			downloads.set(blob.sha, download);
		}
		return download;
	};
	const skillFile = (folder: string) => (folder ? `${folder}/SKILL.md` : "SKILL.md");

	let folder: string | undefined;
	if (source.path !== undefined) {
		folder = folders.find((found) => found === source.path);
	} else if (source.skill !== undefined) {
		const wanted = source.skill.toLowerCase();
		let matches = folders.filter((found) => baseName(found).toLowerCase() === wanted);
		// A skill's name is usually its folder's, but not always.
		if (matches.length === 0) {
			const named = await inBatches(folders.slice(0, MAX_OPENED), async (found) => {
				const content = await read(skillFile(found));
				const parsed = content ? parseSkill(skillFile(found), Buffer.from(content, "base64").toString("utf8")) : null;
				return parsed?.name.toLowerCase() === wanted ? found : null;
			});
			matches = named.filter((found) => found !== null);
		}
		// The usual layout first, then the shortest path.
		matches = matches.sort(
			(a, b) => Number(!/(^|\/)skills\//.test(a)) - Number(!/(^|\/)skills\//.test(b)) || a.length - b.length,
		);
		folder = matches[0];
	} else if (folders.length === 1) {
		folder = folders[0];
	} else if (folders.length > 1) {
		return { ok: false, reason: "choose", names: [...new Set(folders.map(baseName))].sort().slice(0, 20) };
	}
	if (folder === undefined) return { ok: false, reason: "skill_not_found" };

	const inside = blobs.filter((blob) => folder === "" || blob.path.startsWith(`${folder}/`));
	const bytes = inside.reduce((sum, blob) => sum + blob.size, 0);
	if (inside.length > MAX_SKILL_FILES || bytes > MAX_SKILL_BYTES) return { ok: false, reason: "too_large" };

	const start = folder === "" ? 0 : folder.length + 1;
	const files = await inBatches(inside, async (blob) => ({
		path: blob.path.slice(start),
		content: (await read(blob.path)) ?? "",
	}));

	const main = files.find((file) => file.path === "SKILL.md");
	const parsed = main ? parseSkill(skillFile(folder), Buffer.from(main.content, "base64").toString("utf8")) : null;
	if (!parsed) return { ok: false, reason: "invalid" };
	if (!SKILL_NAME.test(parsed.name)) return { ok: false, reason: "bad_name" };

	return {
		ok: true,
		skill: {
			name: parsed.name,
			description: parsed.description,
			repo: source.repo,
			path: folder,
			ref: source.ref ?? null,
			commitSha,
			files,
			bytes,
		},
	};
}

/** One result of a skills.sh search. `id` is "owner/repo/skill", which `parseSkillSource` reads. */
export type SkillHit = { id: string; name: string; installs: number };

const SEARCH_URL = "https://skills.sh/api/search";
const MAX_HITS = 10;
const HIT_ID = new RegExp(`^${OWNER}/${REPO}/${SLUG}$`);

/**
 * Searches skills.sh. This is the open endpoint the `skills find` command uses; the documented
 * API needs a Vercel login. Anything malformed in the answer is left out.
 */
export async function searchSkills(
	query: string,
	options: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<SkillHit[]> {
	const response = await (options.fetch ?? fetch)(`${SEARCH_URL}?${new URLSearchParams({ q: query })}`, {
		signal: options.signal ?? AbortSignal.timeout(15_000),
		headers: { accept: "application/json" },
	});
	if (!response.ok) throw new Error(`skills.sh answered ${response.status}`);
	const body = (await response.json()) as { skills?: unknown };
	const hits: SkillHit[] = [];
	for (const entry of Array.isArray(body.skills) ? body.skills : []) {
		const { id, name, installs } = (entry ?? {}) as Record<string, unknown>;
		if (typeof id !== "string" || !HIT_ID.test(id)) continue;
		hits.push({
			id,
			name: typeof name === "string" ? name.replace(/[^\w .:-]/g, "").slice(0, 80) : id,
			installs: typeof installs === "number" && Number.isFinite(installs) ? Math.max(0, Math.round(installs)) : 0,
		});
		if (hits.length === MAX_HITS) break;
	}
	return hits;
}
