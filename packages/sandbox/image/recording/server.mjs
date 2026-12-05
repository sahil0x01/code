// Runs inside the browser sandbox: starts the app once, keeps Chromium open, and serves a
// small loopback API the worker uses for snapshots, clicks, typing and frames. The spec is
// written by the worker and deleted as soon as it is read.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const specPath = process.argv[2];
const spec = JSON.parse(await readFile(specPath, "utf8"));
await unlink(specPath).catch(() => {});
await mkdir(spec.outDir, { recursive: true }).catch(() => {});

const SIZE = { width: 1280, height: 720 };
const MAX_PROBLEMS = 20;
const TOKEN = spec.token;
let port = spec.port;
let baseURL = `http://127.0.0.1:${port}`;
let app;
let server;
let appLog = "";
let browser;
let context;
let page;
let seq = 0;
let lastFrame = "";
let closed = false;

const consoleProblems = [];
const networkProblems = [];
const note = (list, text) => {
	if (list.length < MAX_PROBLEMS) list.push(String(text).slice(0, 500));
};
const message = (error) => String(error?.message ?? error).slice(0, 2000);

function stopApp() {
	if (!app?.pid) return;
	try {
		process.kill(-app.pid, "SIGKILL");
	} catch {}
}

async function finish(result, code = 0) {
	if (closed) return;
	closed = true;
	try {
		await browser?.close();
	} catch {}
	stopApp();
	server?.close();
	setTimeout(() => process.exit(code), 20);
}

for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
	process.on(signal, () => finish({ ok: true, stopped: true }));
}
process.on("exit", stopApp);

const freePort = () =>
	new Promise((resolve, reject) => {
		const probe = createNetServer();
		probe.once("error", reject);
		probe.listen(0, () => {
			const { port: free } = probe.address();
			probe.close(() => resolve(free));
		});
	});

async function answers(url = baseURL) {
	try {
		await fetch(url, { signal: AbortSignal.timeout(1500), redirect: "manual" });
		return true;
	} catch {
		return false;
	}
}

async function startApp() {
	if (!spec.startCommand) return;
	if (await answers()) {
		port = await freePort();
		baseURL = `http://127.0.0.1:${port}`;
		if (await answers()) {
			throw new Error("Something was already using the app port and no other port could be used.");
		}
	}

	app = spawn("sh", ["-c", spec.startCommand], {
		cwd: spec.workdir,
		env: {
			...process.env,
			...spec.env,
			PORT: String(port),
			HOST: "127.0.0.1",
			HOSTNAME: "127.0.0.1",
		},
		detached: true,
		stdio: ["ignore", "pipe", "pipe"],
	});
	for (const stream of [app.stdout, app.stderr]) {
		stream.on("data", (chunk) => {
			appLog = (appLog + chunk).slice(-4000);
		});
	}

	const deadline = Date.now() + (spec.startTimeoutMs ?? 90_000);
	while (!(await answers())) {
		if (app.exitCode !== null) {
			throw new Error(`The app exited before it was ready:\n${appLog}`);
		}
		if (Date.now() > deadline) {
			throw new Error(`The app did not answer on its port in time:\n${appLog}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 400));
	}
}

async function watchPage(target) {
	target.on("console", (entry) => {
		if (["error", "warning"].includes(entry.type())) note(consoleProblems, `${entry.type()}: ${entry.text()}`);
	});
	target.on("pageerror", (error) => note(consoleProblems, `uncaught: ${error.message}`));
	target.on("requestfailed", (request) =>
		note(networkProblems, `${request.method()} ${request.url()} ${request.failure()?.errorText ?? "failed"}`),
	);
	target.on("response", (response) => {
		if (response.status() >= 400) note(networkProblems, `${response.status()} ${response.url()}`);
	});
}

async function newPage() {
	await context?.close().catch(() => {});
	context = await browser.newContext({ viewport: SIZE, baseURL: spec.startCommand ? baseURL : undefined });
	page = await context.newPage();
	page.setDefaultTimeout(10_000);
	await watchPage(page);
	seq = 0;
	lastFrame = "";
}

async function startBrowser() {
	const { chromium } = await import("/opt/prefill/node_modules/@playwright/test/index.mjs");
	browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
	await newPage();
	if (spec.startCommand) await page.goto(baseURL, { waitUntil: "domcontentloaded" }).catch(() => {});
}

const elementsScript = `(() => {
	const selector = 'a,button,input,textarea,select,[role="button"],[role="link"],[role="tab"],[role="checkbox"],[contenteditable="true"]';
	const visible = (el) => {
		const rect = el.getBoundingClientRect();
		const style = getComputedStyle(el);
		return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
	};
	const all = [...document.querySelectorAll(selector)].filter(visible).slice(0, 80);
	document.querySelectorAll('[data-prefill-ref]').forEach((el) => el.removeAttribute('data-prefill-ref'));
	return all.map((el, index) => {
		const ref = 'e' + (index + 1);
		el.setAttribute('data-prefill-ref', ref);
		const rect = el.getBoundingClientRect();
		const label = (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
		return {
			ref,
			tag: el.tagName.toLowerCase(),
			role: el.getAttribute('role') || undefined,
			label,
			x: Math.round(rect.x),
			y: Math.round(rect.y),
			w: Math.round(rect.width),
			h: Math.round(rect.height),
		};
	});
})()`;

async function snapshot(wantScreenshot) {
	const url = page.url();
	const title = await page.title().catch(() => "");
	const tree = await page
		.locator("body")
		.ariaSnapshot({ timeout: 5000 })
		.catch((error) => `The page could not be read: ${message(error)}`);
	const elements = await page.evaluate(elementsScript).catch(() => []);
	const lines = [
		`Page: ${url}`,
		title ? `Title: ${title}` : "",
		elements.length > 0 ? "Interactive elements:" : "",
		...elements.map(
			(el) =>
				`- [${el.ref}] ${el.role ?? el.tag}${el.label ? ` "${el.label}"` : ""} at ${el.x},${el.y} ${el.w}x${el.h}`,
		),
		"Page structure:",
		tree.slice(0, 12_000),
	];
	if (wantScreenshot) {
		const picture = await page.screenshot({ type: "jpeg", quality: 72 });
		lines.push(`A screenshot follows.`);
		return { text: lines.filter(Boolean).join("\n"), picture: picture.toString("base64") };
	}
	return { text: lines.filter(Boolean).join("\n") };
}

function within(ms, promise) {
	let timer;
	const limit = new Promise((_, reject) => {
		timer = setTimeout(() => reject(new Error(`The check took longer than ${ms} ms`)), ms);
	});
	return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/** Runs an optional agent script in the existing page and reports what the page shows. */
async function check(input) {
	if (!page) throw new Error("The browser is not ready.");
	consoleProblems.length = 0;
	networkProblems.length = 0;
	// Reload the current page so the report is about this load, not an earlier one.
	const target = input.path
		? `http://127.0.0.1:${port}${input.path}`
		: page.url() === "about:blank"
			? baseURL
			: page.url();
	await page.goto(target, { waitUntil: "domcontentloaded" });
	let script;
	let failure = null;
	try {
		if (input.script) {
			// The same path is reused for every check, so a query keeps Node from caching the old script.
			const module = await import(`${pathToFileURL(input.script).href}?v=${Date.now()}`);
			script = module.default;
			if (typeof script !== "function") throw new Error("The check script needs a default export function");
		}
		const { expect } = await import("/opt/prefill/node_modules/@playwright/test/index.mjs");
		if (script) await within(input.timeoutMs ?? 60_000, script({ page, expect, baseURL, shot: async () => {} }));
		await page.waitForTimeout(300);
	} catch (error) {
		failure = message(error);
	}
	const snapshot = await page
		.locator("body")
		.ariaSnapshot({ timeout: 5000 })
		.catch((error) => `The page could not be read: ${message(error)}`);
	const picture = input.picture
		? (await page.screenshot({ type: "jpeg", quality: 70 })).toString("base64")
		: undefined;
	return {
		status: "checked",
		passed: failure === null,
		error: failure,
		url: page.url(),
		snapshot: snapshot.slice(0, 12_000),
		console: consoleProblems,
		network: networkProblems,
		...(picture && { picture }),
	};
}

async function frame() {
	const picture = await page.screenshot({ type: "jpeg", quality: 65 });
	const hash = createHash("sha1").update(picture).digest("hex");
	if (hash === lastFrame) return { ok: true, changed: false, seq };
	lastFrame = hash;
	seq += 1;
	await writeFile(`${spec.outDir}/frame.jpg`, picture);
	return { ok: true, changed: true, seq };
}

async function run(action, input) {
	switch (action) {
		case "status": {
			return {
				ok: true,
				ready: true,
				url: page.url(),
				title: await page.title().catch(() => ""),
				running: app ? app.exitCode === null : false,
				seq,
				appLog: appLog.slice(-2000),
			};
		}
		case "open": {
			const target = input.url ?? (spec.startCommand ? baseURL : "about:blank");
			if (input.path) await page.goto(`http://127.0.0.1:${port}${input.path}`, { waitUntil: "domcontentloaded" });
			else await page.goto(target, { waitUntil: "domcontentloaded" });
			await page.waitForTimeout(300);
			return { ok: true, url: page.url(), title: await page.title().catch(() => "") };
		}
		case "snapshot":
			return { ok: true, ...(await snapshot(input.screenshot === true)) };
		case "click": {
			if (input.ref) {
				await page.locator(`[data-prefill-ref="${String(input.ref).replaceAll(/[^e0-9]/g, "")}"]`).click({ timeout: 8000 });
			} else if (Number.isFinite(input.x) && Number.isFinite(input.y)) {
				await page.mouse.click(Number(input.x), Number(input.y));
			} else {
				throw new Error("A click needs a ref or x and y.");
			}
			await page.waitForTimeout(250);
			return { ok: true, url: page.url() };
		}
		case "type": {
			if (input.ref) {
				await page.locator(`[data-prefill-ref="${String(input.ref).replaceAll(/[^e0-9]/g, "")}"]`).click({ timeout: 8000 });
			}
			await page.keyboard.insertText(String(input.text ?? ""));
			if (input.submit) await page.keyboard.press("Enter");
			await page.waitForTimeout(150);
			return { ok: true, url: page.url() };
		}
		case "press": {
			await page.keyboard.press(String(input.key ?? "Enter"));
			await page.waitForTimeout(150);
			return { ok: true, url: page.url() };
		}
		case "scroll": {
			await page.mouse.wheel(0, Number(input.dy ?? 400));
			await page.waitForTimeout(150);
			return { ok: true, url: page.url() };
		}
		case "screenshot": {
			const picture = await page.screenshot({ type: "jpeg", quality: 78, fullPage: input.fullPage === true });
			return { ok: true, picture: picture.toString("base64"), url: page.url() };
		}
		case "frame":
			return frame();
		case "check":
			return check(input);
		case "reload": {
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForTimeout(300);
			return { ok: true, url: page.url() };
		}
		case "console":
			return { ok: true, problems: consoleProblems };
		case "network":
			return { ok: true, problems: networkProblems };
		case "reset": {
			await newPage();
			if (spec.startCommand) await page.goto(baseURL, { waitUntil: "domcontentloaded" }).catch(() => {});
			return { ok: true, url: page.url() };
		}
		case "close":
			finish({ ok: true });
			return { ok: true };
		default:
			throw new Error(`Unknown browser action: ${action}`);
	}
}

const queue = [];
let busy = false;

async function drain() {
	if (busy) return;
	busy = true;
	try {
		while (queue.length > 0) {
			const { action, input, resolve } = queue.shift();
			try {
				resolve(await run(action, input));
			} catch (error) {
				resolve({ ok: false, error: message(error) });
			}
		}
	} finally {
		busy = false;
	}
}

server = createServer(async (request, response) => {
	const send = (status, body) => {
		const text = JSON.stringify(body);
		response.writeHead(status, {
			"content-type": "application/json",
			"content-length": Buffer.byteLength(text),
		});
		response.end(text);
	};
	try {
		if (request.headers["x-prefill-token"] !== TOKEN) return send(401, { ok: false, error: "unauthorized" });
		if (request.method === "GET" && request.url === "/status") {
			return send(200, await run("status", {}));
		}
		if (request.method === "POST" && request.url === "/command") {
			let body = "";
			for await (const chunk of request) {
				body += chunk;
				if (body.length > 2_000_000) throw new Error("The command was too large.");
			}
			const { action, ...input } = JSON.parse(body || "{}");
			const result = await new Promise((resolve) => {
				queue.push({ action, input, resolve });
				void drain();
			});
			return send(result.ok === false ? 400 : 200, result);
		}
		send(404, { ok: false, error: "not found" });
	} catch (error) {
		send(400, { ok: false, error: message(error) });
	}
});

try {
	await startApp();
	await startBrowser();
	server.listen(spec.controlPort, "127.0.0.1", () => {
		writeFile(`${spec.outDir}/ready.json`, JSON.stringify({ controlPort: spec.controlPort, appPort: port })).catch(
			() => {},
		);
	});
} catch (error) {
	await writeFile(`${spec.outDir}/error.txt`, message(error)).catch(() => {});
	await finish({ ok: false, error: message(error) }, 1);
}
