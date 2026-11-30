import { describe, expect, it } from "vitest";
import { createFileCache } from "./file-cache";
import type { FileResponse } from "./file-handler";

const file: FileResponse = { state: "ok", text: "hi", url: "u" };
const request = (name: string) => ({ key: name, url: `/${name}` });
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A loader whose answers are given by hand. */
function held() {
	const asked: string[] = [];
	const answers: ((response: FileResponse) => void)[] = [];
	const load = (url: string) => {
		asked.push(url);
		return new Promise<FileResponse>((resolve) => answers.push(resolve));
	};
	return { asked, answers, load };
}

describe("createFileCache", () => {
	it("fetches a file once, even while it is still loading", async () => {
		const { asked, answers, load } = held();
		const cache = createFileCache(load);
		const both = [cache.open(request("a")), cache.open(request("a"))];
		answers[0]?.(file);
		expect(await Promise.all(both)).toEqual([file, file]);
		expect(cache.get("a")).toEqual(file);
		await cache.open(request("a"));
		expect(asked).toEqual(["/a"]);
	});

	it("tries again after a failure or a missing file", async () => {
		let calls = 0;
		const cache = createFileCache(async () => {
			if (++calls === 1) throw new Error("offline");
			return { state: "missing", url: "u" };
		});
		await expect(cache.open(request("a"))).rejects.toThrow("offline");
		await cache.open(request("a"));
		await cache.open(request("a"));
		expect(calls).toBe(3);
	});

	it("fetches ahead a few at a time, without making an opened file wait", async () => {
		const { asked, answers, load } = held();
		const cache = createFileCache(load);
		cache.prefetch(["a", "b", "c", "d", "e", "f"].map(request));
		expect(asked).toEqual(["/a", "/b", "/c", "/d"]);
		cache.open(request("f"));
		expect(asked.at(-1)).toBe("/f");
		answers[0]?.(file);
		await settle();
		expect(asked).toEqual(["/a", "/b", "/c", "/d", "/f", "/e"]);
	});

	it("drops what was waiting when asked for something else", async () => {
		const { asked, answers, load } = held();
		const cache = createFileCache(load);
		cache.prefetch(["a", "b", "c", "d", "e"].map(request));
		cache.prefetch([]);
		for (const answer of answers) answer(file);
		await settle();
		expect(asked).toHaveLength(4);
	});

	it("forgets the oldest files", async () => {
		const cache = createFileCache(async () => file);
		for (let index = 0; index <= 300; index++) await cache.open(request(`f${index}`));
		expect(cache.get("f0")).toBeUndefined();
		expect(cache.get("f300")).toEqual(file);
	});
});
