import { randomBytes } from "node:crypto";
import {
	type BrowserClient,
	type BrowserSnapshot,
	type BrowserTools,
	browserTools,
	shellQuote,
	ToolError,
} from "@prefill/agent";
import {
	type BrowserCommandRow,
	claimBrowserCommands,
	createBrowserSession,
	type Db,
	finishBrowserCommand,
	getBrowserSession,
	setBrowserFrame,
	setBrowserSessionStatus,
} from "@prefill/db";
import { type Sandbox, browserDaemon } from "@prefill/sandbox";
import { browserFrameKey } from "@prefill/storage";
import { uploadFile } from "./recording";

const FRAME_EVERY_MS = 900;
const VIEWER_RECENT_MS = 25_000;

type App = { startCommand: string; port: number; startTimeoutMs?: number };

type FrameStore = {
	uploadUrl(key: string): Promise<string>;
	remove(key: string): Promise<void>;
};

export type LiveBrowserOptions = {
	db: Db;
	sandbox: Sandbox;
	app: App;
	env?: Record<string, string>;
	userId: string;
	chatId: string;
	runId: string;
	attempt: number;
	signal: AbortSignal;
	frames?: FrameStore;
};

export type LiveBrowser = {
	tools: BrowserTools;
	client: BrowserClient;
	ensure(): Promise<string>;
	check(input: { path?: string; script?: string; picture?: boolean }): Promise<Record<string, unknown>>;
	close(): Promise<void>;
};

function describe(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number, signal: AbortSignal) {
	return new Promise<void>((resolve) => {
		const timer = setTimeout(done, ms);
		function done() {
			clearTimeout(timer);
			signal.removeEventListener("abort", done);
			resolve();
		}
		if (signal.aborted) done();
		else signal.addEventListener("abort", done, { once: true });
	});
}

/**
 * One browser page per run. The daemon lives inside the sandbox; frames go to R2 and the
 * user's input comes back through the database, so the worker needs no public port.
 */
export function createLiveBrowser(options: LiveBrowserOptions): LiveBrowser {
	const token = randomBytes(18).toString("hex");
	let controlPort = 20_000 + randomBytes(2).readUInt16BE(0) % 10_000;
	const dir = `/tmp/prefill-live-${randomBytes(6).toString("hex")}`;
	const outDir = `${dir}/out`;
	// The app runs in a worktree, so its logs, builds and caches never enter the run's commit.
	const liveWork = `${dir}/work`;
	let sessionId: string | undefined;
	let live = false;
	let liveUrl: string | undefined;
	let starting: Promise<string> | undefined;
	let daemonPid: number | undefined;
	let closed = false;
	let closing = false;
	let pumping = false;
	let timer: NodeJS.Timeout | undefined;

	const stopDaemon = async () => {
		if (!daemonPid) return;
		await options.sandbox
			.exec(`kill -TERM ${daemonPid} 2>/dev/null || true`, { timeoutMs: 5_000 })
			.catch(() => {});
	};

	const request = async (action: string, input: Record<string, unknown> = {}) => {
		const result = await options.sandbox.exec(
			`curl -sS --max-time 25 -H "x-prefill-token: $PREFILL_TOKEN" -H 'content-type: application/json' --data @- http://127.0.0.1:${controlPort}/command`,
			{
				input: JSON.stringify({ action, ...input }),
				env: { PREFILL_TOKEN: token },
				signal: options.signal,
				timeoutMs: 30_000,
			},
		);
		if (result.exitCode !== 0 || result.timedOut) {
			throw new Error(result.stderr.trim() || "The live browser did not answer.");
		}
		let body: Record<string, unknown>;
		try {
			body = JSON.parse(result.stdout);
		} catch {
			throw new Error("The live browser returned no readable result.");
		}
		if (body.ok === false) throw new ToolError(String(body.error ?? "The live browser refused this."));
		return body;
	};

	/** Copies the agent's current files into the app's worktree. Not for frames: too costly. */
	const doSync = async () => {
		const workspace = shellQuote(options.sandbox.workdir);
		const work = shellQuote(liveWork);
		const result = await options.sandbox.exec(
			[
				`cd ${work}`,
				`git reset --hard -q $(git -C ${workspace} rev-parse HEAD)`,
				`patch=$(mktemp)`,
				`(cd ${workspace} && git diff --binary HEAD) > "$patch"`,
				`if [ -s "$patch" ]; then git apply --whitespace=nowarn "$patch" || { rm -f "$patch"; exit 1; }; fi`,
				`rm -f "$patch"`,
				`list=$(mktemp)`,
				`archive=$(mktemp)`,
				`(cd ${workspace} && git ls-files --others --exclude-standard -z) > "$list"`,
				`if [ -s "$list" ]; then (cd ${workspace} && tar --exclude=node_modules --null -cf "$archive" -T "$list") || { rm -f "$list" "$archive"; exit 1; }; tar -xf "$archive" || { rm -f "$list" "$archive"; exit 1; }; fi`,
				`rm -f "$list" "$archive"`,
			].join(" && "),
			{ timeoutMs: 60_000, signal: options.signal },
		);
		if (result.exitCode !== 0 || result.timedOut) {
			throw new ToolError(
				`The live browser could not pick up the latest files.${result.stderr.trim() ? `\n${result.stderr.trim().slice(-800)}` : ""}`,
			);
		}
	};

	let syncing: Promise<void> | undefined;
	/** One sync at a time: a tool and the frame pump can ask together. */
	const sync = () => {
		syncing ??= doSync().finally(() => {
			syncing = undefined;
		});
		return syncing;
	};

	const status = async () => {
		const result = await options.sandbox.exec(
			`curl -fsS --max-time 10 -H "x-prefill-token: $PREFILL_TOKEN" http://127.0.0.1:${controlPort}/status`,
			{ env: { PREFILL_TOKEN: token }, signal: options.signal, timeoutMs: 15_000 },
		);
		if (result.exitCode !== 0 || result.timedOut) return null;
		try {
			return JSON.parse(result.stdout) as Record<string, unknown>;
		} catch {
			return null;
		}
	};

	const start = async () => {
		if (live && sessionId) return liveUrl ?? "";
		if (closed || closing) throw new ToolError("The live browser is closed. Finish the visual work without it.");
		// Every attempt gets its own port, so a daemon left by a failed start cannot block the retry.
		controlPort = 20_000 + randomBytes(2).readUInt16BE(0) % 10_000;
		if (!sessionId) {
			const row = await createBrowserSession(options.db, {
				chatId: options.chatId,
				runId: options.runId,
				userId: options.userId,
			});
			sessionId = row.id;
		} else {
			await setBrowserSessionStatus(options.db, sessionId, "starting").catch(() => {});
		}

		const made = await options.sandbox.exec(
			[
				`mkdir -p ${shellQuote(dir)}`,
				`git -C ${shellQuote(options.sandbox.workdir)} worktree remove --force ${shellQuote(liveWork)} 2>/dev/null || true`,
				`rm -rf ${shellQuote(liveWork)}`,
				`git -C ${shellQuote(options.sandbox.workdir)} worktree add --detach ${shellQuote(liveWork)} HEAD`,
				`{ ln -s ${shellQuote(options.sandbox.workdir)}/node_modules ${shellQuote(liveWork)}/node_modules 2>/dev/null || true; }`,
			].join(" && "),
			{ timeoutMs: 60_000, signal: options.signal },
		);
		if (made.exitCode !== 0 || made.timedOut) {
			await setBrowserSessionStatus(options.db, sessionId, "failed", {
				error: made.stderr.trim().slice(-500) || "The app's worktree could not be created.",
			});
			throw new ToolError(
				`The live app could not be prepared.${made.stderr.trim() ? `\n${made.stderr.trim().slice(-800)}` : ""}`,
			);
		}
		// The first start and every retry begin from the files as they are now, including work
		// the agent has not committed yet.
		try {
			await sync();
		} catch (error) {
			await setBrowserSessionStatus(options.db, sessionId, "failed", {
				error: describe(error),
			});
			throw error;
		}

		const specPath = `${dir}/spec.json`;
		await options.sandbox.writeFile(`${dir}/server.mjs`, browserDaemon());
		await options.sandbox.writeFile(
			specPath,
			JSON.stringify({
				startCommand: options.app.startCommand,
				port: options.app.port,
				startTimeoutMs: options.app.startTimeoutMs,
				workdir: liveWork,
				controlPort,
				token,
				outDir,
				env: options.env ?? {},
			}),
		);
		const started = await options.sandbox.exec(
			`cd ${shellQuote(dir)} && setsid nohup node server.mjs spec.json > daemon.log 2>&1 < /dev/null & echo $!`,
			{ timeoutMs: 15_000, signal: options.signal },
		);
		if (started.exitCode !== 0) {
			await setBrowserSessionStatus(options.db, sessionId, "failed", {
				error: started.stderr.trim().slice(-500) || "The browser daemon could not start.",
			});
			throw new ToolError("The live browser could not start.");
		}
		const pid = Number(started.stdout.trim());
		if (Number.isInteger(pid) && pid > 0) daemonPid = pid;
		if (closing) {
			await stopDaemon();
			throw new ToolError("The live browser was closed before it finished starting.");
		}

		const read = (path: string) =>
			options.sandbox
				.readFile(path)
				.then((bytes) => new TextDecoder().decode(bytes).slice(-1500))
				.catch(() => "");
		// The app may need a while to install or boot; the daemon reports when both are ready.
		const deadline = Date.now() + (options.app.startTimeoutMs ?? 90_000) + 30_000;
		while (Date.now() < deadline && !options.signal.aborted && !closing) {
			await sleep(500, options.signal);
			const now = await status();
			if (!now) {
				// The daemon writes the app's own output before it exits, so fail with that
				// instead of waiting out the whole start timeout.
				const early = await read(`${outDir}/error.txt`);
				if (early) {
					await setBrowserSessionStatus(options.db, sessionId, "failed", { error: early });
					throw new ToolError(`The live browser could not start.\n${early}`);
				}
				continue;
			}
			live = true;
			liveUrl = String(now.url ?? "");
			await setBrowserSessionStatus(options.db, sessionId, "live", { url: liveUrl });
			startPump();
			return liveUrl;
		}
		const detail = (await read(`${outDir}/error.txt`)) || (await read(`${dir}/daemon.log`));
		await setBrowserSessionStatus(options.db, sessionId, "failed", {
			error: detail || "The live browser did not become ready.",
		});
		throw new ToolError(
			`The live browser did not become ready.${detail ? `\n${detail}` : ""}`,
		);
	};

	/** One startup for the background opener and every tool that arrives while it runs. */
	const ensure = () => {
		if (live && sessionId) return Promise.resolve(liveUrl ?? "");
		starting ??= start().finally(() => {
			starting = undefined;
		});
		return starting;
	};

	const checkControl = async () => {
		if (!sessionId) return;
		const row = await getBrowserSession(options.db, sessionId);
		if (row?.controller === "user") {
			throw new ToolError(
				"The user has taken control of the live browser. Wait, or ask them to hand it back before using it.",
			);
		}
	};

	const client: BrowserClient = {
		async open({ path }) {
			await ensure();
			await sync();
			const result = await request("open", path ? { path } : {});
			return { url: String(result.url ?? ""), title: String(result.title ?? "") };
		},
		async snapshot({ screenshot }): Promise<BrowserSnapshot> {
			await ensure();
			await sync();
			await checkControl();
			const result = await request("snapshot", { screenshot: screenshot === true });
			const picture =
				typeof result.picture === "string"
					? { data: Buffer.from(result.picture, "base64"), mediaType: "image/jpeg" as const }
					: undefined;
			return { text: String(result.text ?? ""), ...(picture && { picture }) };
		},
		async click(input) {
			await ensure();
			await sync();
			await checkControl();
			const result = await request("click", input);
			return `Clicked. The page is at ${String(result.url ?? "the same address")}.`;
		},
		async type(input) {
			await ensure();
			await sync();
			await checkControl();
			const result = await request("type", input);
			return `Typed${input.submit ? " and pressed Enter" : ""}. The page is at ${String(result.url ?? "the same address")}.`;
		},
		async press(key) {
			await ensure();
			await sync();
			await checkControl();
			await request("press", { key });
			return `Pressed ${key}.`;
		},
		async scroll(dy) {
			await ensure();
			await sync();
			await checkControl();
			await request("scroll", { dy });
			return dy >= 0 ? "Scrolled down." : "Scrolled up.";
		},
		async screenshot({ fullPage }) {
			await ensure();
			await sync();
			await checkControl();
			const result = await request("screenshot", { fullPage: fullPage === true });
			if (typeof result.picture !== "string") throw new ToolError("The browser returned no screenshot.");
			return { data: Buffer.from(result.picture, "base64"), url: String(result.url ?? "") };
		},
		async console() {
			await ensure();
			await checkControl();
			const result = await request("console");
			return Array.isArray(result.problems) ? result.problems.map(String) : [];
		},
		async network() {
			await ensure();
			await checkControl();
			const result = await request("network");
			return Array.isArray(result.problems) ? result.problems.map(String) : [];
		},
		async close() {
			if (closed) return "The live browser is already closed.";
			closed = true;
			clearInterval(timer);
			try {
				await request("close");
			} catch {}
			if (sessionId) await setBrowserSessionStatus(options.db, sessionId, "closed");
			return "Closed the live browser.";
		},
	};

	const applyCommand = async (command: BrowserCommandRow) => {
		switch (command.kind) {
			case "click":
				await request("click", command.payload);
				break;
			case "type":
				await request("type", command.payload);
				break;
			case "key":
				await request("press", { key: command.payload.key ?? "Enter" });
				break;
			case "scroll":
				await request("scroll", { dy: command.payload.dy ?? 400 });
				break;
		}
	};

	const pump = async () => {
		if (pumping || closed || !sessionId) return;
		pumping = true;
		try {
			const session = await getBrowserSession(options.db, sessionId);
			if (!session || session.status !== "live") return;

			const commands = await claimBrowserCommands(options.db, sessionId, 5);
			if (commands.length > 0) {
				try {
					await sync();
				} catch (error) {
					for (const command of commands) {
						await finishBrowserCommand(options.db, command.id, false, describe(error));
					}
					return;
				}
			}
			for (const command of commands) {
				try {
					await applyCommand(command);
					await finishBrowserCommand(options.db, command.id, true);
				} catch (error) {
					await finishBrowserCommand(options.db, command.id, false, describe(error));
				}
			}

			if (!options.frames || options.signal.aborted) return;
			const watching =
				session.viewerAt !== null && Date.now() - session.viewerAt.getTime() < VIEWER_RECENT_MS;
			if (!watching) return;

			const frame = await request("frame");
			if (frame.changed !== true) return;
			const seq = Number(frame.seq ?? 0);
			const key = browserFrameKey({ userId: options.userId, chatId: options.chatId, sessionId, seq });
			const uploadUrl = await options.frames.uploadUrl(key);
			const problem = await uploadFile(
				options.sandbox,
				`${outDir}/frame.jpg`,
				uploadUrl,
				"image/jpeg",
				options.signal,
			);
			if (problem) throw new Error(problem);
			const { replaced } = await setBrowserFrame(options.db, sessionId, key, seq);
			if (replaced) await options.frames.remove(replaced).catch(() => {});
		} catch (error) {
			// A frame that cannot be stored must not fail the run; the agent can still work.
			console.warn("live browser frame", describe(error));
		} finally {
			pumping = false;
		}
	};

	const startPump = () => {
		if (timer) return;
		timer = setInterval(() => void pump(), FRAME_EVERY_MS);
		timer.unref?.();
	};

	return {
		tools: browserTools(client),
		client,
		ensure,
		async check(input) {
			await ensure();
			await sync();
			await checkControl();
			return request("check", input);
		},
		async close() {
			if (!sessionId) {
				closed = true;
				return;
			}
			if (!closed) {
				closing = true;
				// The agent may have finished editing after its last browser action. Show the last
				// state to the viewer before taking the app away.
				if (live && !options.signal.aborted) {
					await sync().catch(() => {});
					await request("reload").catch(() => {});
					if (options.frames) await sleep(1_100, options.signal);
				}
				// TERM lets the daemon stop the app's process group even if it is still starting;
				// proof must not race a half-started app for the same port.
				await stopDaemon();
				if (starting) await starting.catch(() => {});
				// A start that was already past its closing check may have launched the daemon.
				await stopDaemon();
				closed = true;
				clearInterval(timer);
				try {
					await request("close");
				} catch {}
				await setBrowserSessionStatus(options.db, sessionId, "closed").catch(() => {});
			}
		},
	};
}
