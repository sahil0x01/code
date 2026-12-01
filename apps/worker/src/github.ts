import { createAppAuth } from "@octokit/auth-app";

export function createTokenMinter(options: { appId: string; privateKeyBase64: string }) {
	const auth = createAppAuth({
		appId: options.appId,
		privateKey: Buffer.from(options.privateKeyBase64, "base64").toString("utf8"),
	});

	// Limited to the one repository, its contents and its pull requests.
	return async (input: { installationId: number; repository: string }) => {
		const name = input.repository.split("/")[1];
		if (!name) throw new Error(`Invalid repository name: ${input.repository}`);
		const result = await auth({
			type: "installation",
			installationId: input.installationId,
			repositoryNames: [name],
			permissions: { contents: "write", pull_requests: "write" },
		});
		return result.token;
	};
}

const API = "https://api.github.com";

type Mint = ReturnType<typeof createTokenMinter>;

type PullRequestRequest = {
	installationId: number;
	repository: string;
	head: string;
	base: string;
	title: string;
	body: string;
};

export class GitHubError extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
		this.name = "GitHubError";
	}
}

async function call(token: string, path: string, init: { method?: string; body?: unknown } = {}, fetcher = fetch) {
	const response = await fetcher(`${API}${path}`, {
		method: init.method ?? "GET",
		headers: {
			authorization: `Bearer ${token}`,
			accept: "application/vnd.github+json",
			"x-github-api-version": "2022-11-28",
			"content-type": "application/json",
		},
		body: init.body === undefined ? undefined : JSON.stringify(init.body),
	});
	const data = (await response.json().catch(() => ({}))) as {
		message?: string;
		errors?: { message?: string }[];
	};
	if (!response.ok) {
		const detail = data.errors?.map((e) => e.message).filter(Boolean).join("; ");
		throw new GitHubError([data.message, detail].filter(Boolean).join(": ") || `GitHub returned ${response.status}`, response.status);
	}
	return data;
}

// One PR per chat branch: reuses an open one if it exists, and returns null while the
// branch has no commits beyond the base, so there is nothing to propose.
export function createPullRequestOpener(mint: Mint, fetcher: typeof fetch = fetch) {
	return async (input: PullRequestRequest): Promise<{ number: number; url: string } | null> => {
		const token = await mint({ installationId: input.installationId, repository: input.repository });
		const owner = input.repository.split("/")[0] ?? "";

		const open = (await call(
			token,
			`/repos/${input.repository}/pulls?state=open&head=${encodeURIComponent(`${owner}:${input.head}`)}`,
			{},
			fetcher,
		)) as unknown as { number: number; html_url: string }[];
		const existing = open[0];
		if (existing) return { number: existing.number, url: existing.html_url };

		try {
			const created = (await call(
				token,
				`/repos/${input.repository}/pulls`,
				{ method: "POST", body: { title: input.title, body: input.body, head: input.head, base: input.base } },
				fetcher,
			)) as unknown as { number: number; html_url: string };
			return { number: created.number, url: created.html_url };
		} catch (error) {
			if (error instanceof GitHubError && error.status === 422 && /no commits between/i.test(error.message)) {
				return null;
			}
			if (error instanceof GitHubError && error.status === 403) {
				throw new GitHubError(
					`${error.message}. The GitHub App needs the "Pull requests: Read and write" permission, accepted on the installation.`,
					403,
				);
			}
			throw error;
		}
	};
}

const SECTION = /\n*<!-- prefill-recording -->[\s\S]*?<!-- \/prefill-recording -->/;

export type ProofLinks = {
	passed: boolean;
	/** Where the video and screenshots live, when they were saved in the repository. */
	video?: string;
	shots?: { label: string; url: string }[];
	/** The app's own page for the video, used when nothing could be saved in the repository. */
	appLink?: string;
};

const altText = (label: string) => label.replaceAll(/[[\]]/g, "").replaceAll(/\s+/g, " ").trim() || "Screenshot";

/** Replaces only the recording section of a PR description, leaving the rest as written. */
export function withRecordingSection(body: string, proof: ProofLinks) {
	const checks = proof.passed ? "The script's checks passed." : "The script's checks failed.";
	const lines = [checks];
	for (const shot of proof.shots ?? []) lines.push(`![${altText(shot.label)}](${shot.url})`);
	if (proof.video) lines.push(`[Watch the video](${proof.video})`);
	else if (proof.appLink) {
		lines.push(`[See the latest video and screenshots](${proof.appLink}) (sign-in required, kept for 7 days).`);
	}
	const section = `<!-- prefill-recording -->\n### Proof\n${lines.join("\n\n")}\n<!-- /prefill-recording -->`;
	return `${body.replace(SECTION, "").trimEnd()}\n\n${section}`.trim();
}

export type ProofFiles = {
	video: Uint8Array;
	shots: { bytes: Uint8Array; label: string }[];
};

// A branch of its own, with no history shared with the code, so nothing is merged by accident.
const PROOF_BRANCH = "prefill-proof";

/** Saves the files on the proof branch and returns where each one can be seen. */
async function saveProof(
	token: string,
	repository: string,
	number: number,
	files: ProofFiles,
	fetcher: typeof fetch,
) {
	const git = `/repos/${repository}/git`;
	const ref = `${git}/ref/heads/${PROOF_BRANCH}`;
	const tip = await call(token, ref, {}, fetcher)
		.then((data) => (data as unknown as { object: { sha: string } }).object.sha)
		.catch((error) => {
			if (error instanceof GitHubError && error.status === 404) return null;
			throw error;
		});
	const baseTree = tip
		? ((await call(token, `${git}/commits/${tip}`, {}, fetcher)) as unknown as { tree: { sha: string } }).tree.sha
		: undefined;

	const entries = [
		{ path: `pr-${number}/video.webm`, bytes: files.video },
		...files.shots.map((shot, index) => ({ path: `pr-${number}/shot-${index + 1}.png`, bytes: shot.bytes })),
	];
	const tree: { path: string; mode: "100644"; type: "blob"; sha: string }[] = [];
	for (const entry of entries) {
		const blob = (await call(
			token,
			`${git}/blobs`,
			{ method: "POST", body: { content: Buffer.from(entry.bytes).toString("base64"), encoding: "base64" } },
			fetcher,
		)) as unknown as { sha: string };
		tree.push({ path: entry.path, mode: "100644", type: "blob", sha: blob.sha });
	}
	const saved = (await call(
		token,
		`${git}/trees`,
		{ method: "POST", body: { tree, ...(baseTree && { base_tree: baseTree }) } },
		fetcher,
	)) as unknown as { sha: string };
	const commit = (await call(
		token,
		`${git}/commits`,
		{
			method: "POST",
			body: { message: `Proof for pull request #${number}`, tree: saved.sha, parents: tip ? [tip] : [] },
		},
		fetcher,
	)) as unknown as { sha: string };
	if (tip) {
		await call(token, `${git}/refs/heads/${PROOF_BRANCH}`, { method: "PATCH", body: { sha: commit.sha } }, fetcher);
	} else {
		await call(
			token,
			`${git}/refs`,
			{ method: "POST", body: { ref: `refs/heads/${PROOF_BRANCH}`, sha: commit.sha } },
			fetcher,
		);
	}
	// Tied to this commit, so a later run does not change what an older description shows.
	const view = (path: string) => `https://github.com/${repository}/blob/${commit.sha}/${path}?raw=true`;
	return {
		video: view(`pr-${number}/video.webm`),
		shots: files.shots.map((shot, index) => ({ label: shot.label, url: view(`pr-${number}/shot-${index + 1}.png`) })),
	};
}

export function createRecordingLinker(mint: Mint, appUrl: string | undefined, fetcher: typeof fetch = fetch) {
	return async (input: {
		installationId: number;
		repository: string;
		number: number;
		chatId: string;
		runId: string;
		passed: boolean;
		files?: ProofFiles;
	}) => {
		const token = await mint({ installationId: input.installationId, repository: input.repository });
		const path = `/repos/${input.repository}/pulls/${input.number}`;
		const pull = (await call(token, path, {}, fetcher)) as unknown as { body: string | null };
		const appLink = appUrl
			? new URL(`/api/chats/${input.chatId}/runs/${input.runId}/video`, appUrl).href
			: undefined;

		let saved: Awaited<ReturnType<typeof saveProof>> | undefined;
		if (input.files) {
			try {
				saved = await saveProof(token, input.repository, input.number, input.files, fetcher);
			} catch (error) {
				// The description still points at the app's copy while it lasts.
				console.warn("could not save the proof in the repository", error instanceof Error ? error.message : error);
			}
		}
		await call(
			token,
			path,
			{ method: "PATCH", body: { body: withRecordingSection(pull.body ?? "", { passed: input.passed, appLink, ...saved }) } },
			fetcher,
		);
	};
}
