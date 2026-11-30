import type { FileResponse } from "./file-handler";

type Request = { key: string; url: string };

/** How many files are fetched ahead of time at once. */
const PARALLEL = 4;
const MAX_ENTRIES = 300;

async function fetchFile(url: string): Promise<FileResponse> {
	let body: FileResponse | { error: string };
	try {
		body = await (await fetch(url, { cache: "no-store" })).json();
	} catch {
		throw new Error("Couldn't load this. Check your connection.");
	}
	if ("error" in body) throw new Error(body.error);
	return body;
}

/**
 * Keeps files in memory, so one is only fetched once. A key must change whenever the
 * content does, which makes an entry safe to show without asking again.
 */
export function createFileCache(load: (url: string) => Promise<FileResponse> = fetchFile) {
	const done = new Map<string, FileResponse>();
	const pending = new Map<string, Promise<FileResponse>>();
	let queue: Request[] = [];
	let ahead = 0;

	const open = ({ key, url }: Request) => {
		const known = done.get(key);
		if (known) return Promise.resolve(known);
		let request = pending.get(key);
		if (!request) {
			request = load(url)
				.then((file) => {
					// A missing file may only be a branch that moved, so it is asked for again.
					if (file.state !== "missing") {
						done.set(key, file);
						// A Map keeps insertion order, so the first key is the oldest.
						if (done.size > MAX_ENTRIES) done.delete(done.keys().next().value as string);
					}
					return file;
				})
				.finally(() => pending.delete(key));
			pending.set(key, request);
		}
		return request;
	};

	const next = () => {
		while (ahead < PARALLEL) {
			const request = queue.shift();
			if (!request) return;
			if (done.has(request.key) || pending.has(request.key)) continue;
			ahead++;
			// A failure here is silent. Opening the file tries again and says why.
			open(request)
				.catch(() => {})
				.finally(() => {
					ahead--;
					next();
				});
		}
	};

	return {
		get: (key: string) => done.get(key),
		/** For a file someone is waiting for. It never queues, and shares a fetch already going. */
		open,
		/** Fetches in the background. Replaces whatever was still waiting. */
		prefetch(requests: Request[]) {
			queue = [...requests];
			next();
		},
	};
}
