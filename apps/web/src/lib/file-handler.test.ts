import { describe, expect, it } from "vitest";
import { type FileDeps, handleFile, handleFiles, type ReadDeps } from "./file-handler";
import { type ContentClient, listFiles, MAX_FILE_BYTES, readFile } from "./file-source";

const id = "3f2b8c1e-1111-4222-8333-123456789abc";
const project = { fullName: "me/repo", installationId: 1, defaultBranch: "main" };
const list = { files: ["a.ts"], skills: [], partial: false, blobs: {} };

const deps = (overrides: Partial<FileDeps> = {}): FileDeps => ({
	getProject: async (userId) => (userId === "me" ? project : null),
	listFiles: async () => list,
	...overrides,
});

describe("handleFiles", () => {
	it("only lists a project of the signed-in user", async () => {
		expect((await handleFiles(deps(), { userId: undefined, projectId: id, branch: null })).status).toBe(401);
		expect((await handleFiles(deps(), { userId: "other", projectId: id, branch: null })).status).toBe(404);
		expect(await (await handleFiles(deps(), { userId: "me", projectId: id, branch: null })).json()).toEqual({
			...list,
			branch: "main",
		});
	});

	it("falls back to the default branch while a chat's branch does not exist", async () => {
		const asked: string[] = [];
		const response = await handleFiles(
			deps({
				listFiles: async (_, __, branch) => {
					asked.push(branch);
					if (branch !== "main") throw Object.assign(new Error("none"), { status: 404 });
					return list;
				},
			}),
			{ userId: "me", projectId: id, branch: "nullfuse/chat-1" },
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ branch: "main" });
		expect(asked).toEqual(["nullfuse/chat-1", "main"]);
	});

	it("says when the project is disconnected, without asking GitHub", async () => {
		const response = await handleFiles(
			deps({
				getProject: async () => ({ ...project, installationId: null }),
				listFiles: async () => {
					throw new Error("asked");
				},
			}),
			{ userId: "me", projectId: id, branch: null },
		);
		expect(response.status).toBe(409);
		expect((await response.json()).error).toContain("disconnected");
	});

	it("shows an empty repository as having no files", async () => {
		const response = await handleFiles(
			deps({
				listFiles: async () => {
					throw Object.assign(new Error("empty"), { status: 409 });
				},
			}),
			{ userId: "me", projectId: id, branch: null },
		);
		expect(await response.json()).toEqual({ files: [], skills: [], partial: false, blobs: {}, branch: "main" });
	});
});

describe("listFiles", () => {
	it("marks folders, leaves out dependencies and finds skills", async () => {
		const tree = [
			{ path: "src", type: "tree" },
			{ path: "src/a.ts", type: "blob", sha: "0123456789abcdef", size: 7 },
			{ path: "node_modules/x.js", type: "blob" },
			{ path: ".agents/skills/release/SKILL.md", type: "blob" },
			{ path: "sub", type: "commit" },
		];
		const result = await listFiles({ git: { getTree: async () => ({ data: { tree } }) } }, "me/repo", "main");
		expect(result).toEqual({
			files: ["src/", "src/a.ts", ".agents/skills/release/SKILL.md"],
			skills: ["release"],
			partial: false,
			blobs: { "src/a.ts": ["0123456789ab", 7] },
		});
	});
});

describe("handleFile", () => {
	const reading = (overrides: Partial<ReadDeps> = {}): ReadDeps => ({
		getProject: async (userId) => (userId === "me" ? project : null),
		readFile: async () => ({ state: "ok", text: "hi" }),
		...overrides,
	});
	const input = { userId: "me", projectId: id, branch: null, path: "src/a.ts" };

	it("only reads a project of the signed-in user", async () => {
		let reads = 0;
		const counting = reading({
			readFile: async () => {
				reads++;
				return { state: "ok", text: "secret" };
			},
		});
		expect((await handleFile(counting, { ...input, userId: undefined })).status).toBe(401);
		expect((await handleFile(counting, { ...input, userId: "other" })).status).toBe(404);
		expect((await handleFile(counting, { ...input, projectId: "1" })).status).toBe(404);
		expect(reads).toBe(0);
		const response = await handleFile(counting, input);
		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
	});

	it("does not read a disconnected project", async () => {
		const response = await handleFile(
			reading({ getProject: async () => ({ ...project, installationId: null }) }),
			input,
		);
		expect(response.status).toBe(409);
	});

	it("refuses paths that could leave the repository", async () => {
		for (const path of [null, "", "/etc/passwd", "../other", "a/../../b", "a//b", "./a", "a/"]) {
			expect((await handleFile(reading(), { ...input, path })).status).toBe(404);
		}
		expect((await handleFile(reading(), { ...input, path: "app/[id]/..rc" })).status).toBe(200);
	});

	it("reads the asked branch, and links to the file on GitHub", async () => {
		const response = await handleFile(reading(), { ...input, branch: "nullfuse/chat-1", path: "a b/#1.ts" });
		expect(await response.json()).toEqual({
			state: "ok",
			text: "hi",
			url: "https://github.com/me/repo/blob/nullfuse/chat-1/a%20b/%231.ts",
		});
	});

	it("does not look at another branch for a missing file", async () => {
		const asked: string[] = [];
		const response = await handleFile(
			reading({
				readFile: async (_, __, branch) => {
					asked.push(branch);
					return { state: "missing" };
				},
			}),
			{ ...input, branch: "nullfuse/chat-1" },
		);
		expect(await response.json()).toMatchObject({ state: "missing" });
		expect(asked).toEqual(["nullfuse/chat-1"]);
	});
});

describe("readFile", () => {
	const client = (answer: () => unknown): ContentClient => ({
		repos: { getContent: async () => ({ data: answer() }) },
	});
	const file = (bytes: Buffer, size = bytes.length) =>
		client(() => ({ type: "file", size, content: bytes.toString("base64") }));
	const failing = (status: number, message = "no") =>
		client(() => {
			throw Object.assign(new Error(message), { status });
		});
	const read = (from: ContentClient) => readFile(from, "me/repo", "main", "a");

	it("decodes text, including an empty file", async () => {
		expect(await read(file(Buffer.from("héllo\n")))).toEqual({ state: "ok", text: "héllo\n" });
		expect(await read(file(Buffer.alloc(0)))).toEqual({ state: "ok", text: "" });
	});

	it("does not show binary files", async () => {
		expect(await read(file(Buffer.from([0x50, 0x4b, 0, 1])))).toEqual({ state: "binary" });
		expect(await read(file(Buffer.from([0xff, 0xfe, 0x41])))).toEqual({ state: "binary" });
	});

	it("does not show large files", async () => {
		expect(await read(file(Buffer.alloc(0), MAX_FILE_BYTES + 1))).toEqual({ state: "too_large" });
		expect(await read(failing(403, "this blob is too_large"))).toEqual({ state: "too_large" });
	});

	it("tells missing files, folders and links apart", async () => {
		expect(await read(failing(404))).toEqual({ state: "missing" });
		expect(await read(client(() => []))).toEqual({ state: "not_file" });
		expect(await read(client(() => ({ type: "symlink", size: 3 })))).toEqual({ state: "not_file" });
		expect(await read(client(() => ({ type: "submodule", size: 0 })))).toEqual({ state: "not_file" });
	});

	it("passes other failures on", async () => {
		await expect(read(failing(403, "rate limit"))).rejects.toThrow("rate limit");
		await expect(read(failing(500))).rejects.toThrow();
	});
});
