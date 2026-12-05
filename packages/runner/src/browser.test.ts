import { browserSession, claimRun, createChat, touchBrowserViewer } from "@prefill/db";
import { connect, Fixtures } from "@prefill/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DockerDriver, dockerAvailable, ensureRecordingImage, type Sandbox } from "@prefill/sandbox";
import { createLiveBrowser, type LiveBrowser } from "./browser";

const hasDocker = await dockerAvailable();
if (!hasDocker && process.env.CI) throw new Error("Docker is required for the live browser test");
if (!hasDocker) console.warn("Docker is not running: skipping the live browser test");

const db = connect();
const fixtures = new Fixtures(db);

const APP = `import { createServer } from "node:http";
import { writeFile } from "node:fs/promises";
const port = Number(process.env.PORT || 3000);
createServer((request, response) => {
	if (request.url === "/api") { response.end("ok"); return; }
	response.setHeader("content-type", "text/html");
	response.end(\`<!doctype html><html><head><title>Live Test</title></head><body>
		<h1>Hello</h1>
		<button id="save" onclick="document.getElementById('out').textContent='clicked'">Save</button>
		<p id="out">waiting</p>
		<input id="name" />
		<button id="echo" onclick="document.getElementById('out').textContent=document.getElementById('name').value">Echo</button>
	</body></html>\`);
}).listen(port, "127.0.0.1");
createServer(async (request, response) => {
	if (request.method !== "PUT") { response.writeHead(405).end(); return; }
	const chunks = [];
	for await (const chunk of request) chunks.push(chunk);
	await writeFile("/tmp/live-app/uploaded.jpg", Buffer.concat(chunks));
	response.end("ok");
}).listen(3402, "127.0.0.1");
`;

describe.skipIf(!hasDocker)("live browser", () => {
	const docker = new DockerDriver();
	let sandbox: Sandbox;
	let live: LiveBrowser | undefined;
	let chatId: string;
	let runId: string;

	beforeAll(async () => {
		const image = await ensureRecordingImage();
		sandbox = await docker.create({ image, memoryMb: 2048 });
		const userId = await fixtures.user();
		const projectId = await fixtures.project(userId);
		const created = await createChat(db, {
			userId,
			projectId,
			baseBranch: "main",
			model: "deepseek-v4-pro",
			content: "Check the page",
		});
		if (!created.ok) throw new Error(created.reason);
		chatId = created.chatId;
		runId = created.runId;
		const claimed = await claimRun(db, runId);
		if (!claimed.ok) throw new Error(claimed.reason);

		await sandbox.writeFile("/tmp/live-app/server.mjs", APP);
		const init = await sandbox.exec(
			"cd /workspace && git init -q && git config user.email test@example.test && git config user.name Test && printf 'live\\n' > README.md && git add README.md && git commit -qm initial",
		);
		if (init.exitCode !== 0) throw new Error(`git init failed: ${init.stderr}`);
		live = createLiveBrowser({
			db,
			sandbox,
			app: { startCommand: "node /tmp/live-app/server.mjs", port: 3401, startTimeoutMs: 20_000 },
			env: {},
			userId,
			chatId,
			runId,
			attempt: claimed.run.attempt,
			signal: new AbortController().signal,
			frames: {
				uploadUrl: async () => "http://127.0.0.1:3402/upload",
				remove: async () => {},
			},
		});
	});

	afterAll(async () => {
		await live?.close();
		await sandbox?.destroy();
		await fixtures.cleanup();
		await db.$client.end();
	});

	it("starts the app, reads the page, clicks and types", async () => {
		if (!live) throw new Error("no live browser");
		const opened = await live.client.open({ path: "/" });
		expect(opened.url).toContain("127.0.0.1");
		expect(opened.title).toBe("Live Test");

		const first = await live.client.snapshot({});
		expect(first.text).toContain("Hello");
		expect(first.text).toContain("Save");
		const save = /\[(e\d+)\] button "Save"/.exec(first.text)?.[1];
		if (!save) throw new Error(`no Save ref in ${first.text}`);
		await live.client.click({ ref: save });

		const afterClick = await live.client.snapshot({});
		expect(afterClick.text).toContain("clicked");

		const input = /\[(e\d+)\] (?:textbox|input)\b/.exec(afterClick.text)?.[1];
		if (!input) throw new Error(`no input ref in ${afterClick.text}`);
		const echo = /\[(e\d+)\] button "Echo"/.exec(afterClick.text)?.[1];
		if (!echo) throw new Error("no Echo ref");

		await live.client.type({ ref: input, text: "hello" });
		await live.client.click({ ref: echo });
		const afterType = await live.client.snapshot({});
		expect(afterType.text).toContain("hello");

		const shot = await live.client.screenshot({});
		expect(shot.data.byteLength).toBeGreaterThan(1000);
		expect(Array.isArray(await live.client.console())).toBe(true);
		expect(Array.isArray(await live.client.network())).toBe(true);

		const [session] = await db
			.select()
			.from(browserSession)
			.where(eq(browserSession.chatId, chatId));
		expect(session?.status).toBe("live");

		// The pane asks for frames; the pump uploads the newest one.
		const [stored] = await db
			.select()
			.from(browserSession)
			.where(eq(browserSession.chatId, chatId));
		if (!stored) throw new Error("no browser session");
		await touchBrowserViewer(db, stored.id);
		const deadline = Date.now() + 15_000;
		let frame = stored.frameKey;
		while (!frame && Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, 500));
			const [next] = await db.select().from(browserSession).where(eq(browserSession.id, stored.id));
			frame = next?.frameKey ?? null;
		}
		expect(frame).toBeTruthy();
	});

	it("closes with the run", async () => {
		if (!live) throw new Error("no live browser");
		await live.close();
		const [session] = await db
			.select()
			.from(browserSession)
			.where(eq(browserSession.runId, runId));
		expect(session?.status).toBe("closed");
	});
});
