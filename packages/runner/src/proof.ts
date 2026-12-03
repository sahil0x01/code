import type { AgentStep } from "@prefill/agent";
import { shellQuote } from "@prefill/agent";
import { readText, type Sandbox } from "@prefill/sandbox";
import { type Recording, recordChange, recordPage, runHarness, SCRIPT_PATH } from "./recording";

/** Where the agent may list commands that show its work. Outside the workspace, so never committed. */
export const COMMANDS_PATH = "/tmp/prefill-record/commands.json";

const MAX_COMMANDS = 8;
const MAX_COMMAND_CHARS = 500;
const MAX_OUTPUT_CHARS = 4_000;
const MAX_DIFF_CHARS = 12_000;
const MAX_FILES = 6;
const MAX_LINES = 40;
const COMMAND_TIMEOUT_MS = 60_000;

export function proofInstructions(app: { port: number } | undefined) {
	const commands = `write ${COMMANDS_PATH} as a JSON array of up to ${MAX_COMMANDS} shell commands that exercise the finished work and print what it does. They are run again after you finish, in the workspace, and their real output is recorded${app ? `, together with the server's log. The app is started for you on port ${app.port}, so call it with curl at http://localhost:${app.port}: the new behaviour, then a request that should fail, and the tests that cover it` : ": run the code you changed, its tests, or a request to what it serves"}. Each must finish on its own within a minute.`;
	const when =
		"The proof must show the real product working, never your own tool calls or reasoning. Record it only when a reviewer would need to see something to trust the work: a change to what a user sees, to how code behaves, or output and logs that settle a question. Write nothing for documentation, comments, renames, formatting or a plain answer.";
	if (!app) return `${when} For code changes, ${commands}`;
	return `${when}
Choose by what you changed:
- Something a user sees or does in the web app (frontend or full stack): write a Playwright script to ${SCRIPT_PATH} that walks through the whole feature as a user would, from where they start to the final result, and checks it with expect. You will be asked for it if it is missing or fails. It must be an ES module like:
export default async ({ page, expect, shot }) => { await page.goto("/"); /* use the feature step by step, assert the result with expect */ await shot("What this shows"); };
Do not import anything, do not start the app (it is started for you on port ${app.port}), and keep it under 30 seconds. If you started the app or any server yourself while working, stop it before you finish (kill its process): a copy left running holds the port, and the app cannot start for the recording. \`shot\` saves a screenshot; call it at up to three moments that matter. Prefer role, label and text locators. To try the same steps first, pass the script to the check_app tool, leaving out \`shot\`.
- Behaviour that does not show in a web page (an API, a job, a background change, a CLI): instead ${commands}
When a change has both, write the script; it can call the API through \`page.request\` too.`;
}

/**
 * Asked as the agent is about to finish. Says what is wrong with the demo of a change to the
 * web app: no script, or one that fails against the app. Null when there is nothing to fix.
 */
export async function demoGap(
	sandbox: Sandbox,
	input: { app?: { startCommand: string; port: number; startTimeoutMs?: number }; env: Record<string, string>; changed: string[]; signal: AbortSignal },
): Promise<string | null> {
	if (!changesCode(input.changed) || input.signal.aborted) return null;
	const script = input.app ? await readText(sandbox, SCRIPT_PATH).catch(() => undefined) : undefined;
	if (script === undefined) {
		if ((await listedCommands(sandbox)).length > 0) return null;
		const ways = input.app
			? `For something a user sees in the web app, write a Playwright script to ${SCRIPT_PATH} that walks through the whole feature and ends on the result. For a backend or any other change, write ${COMMANDS_PATH} as a JSON array of commands (curl against the running app, tests, the code you changed) whose output shows it working.`
			: `Write ${COMMANDS_PATH} as a JSON array of commands (the code you changed, its tests, a request to what it serves) whose output shows it working.`;
		return `[Automatic note] You changed code but left no proof. The reviewer should see the product working, not a record of your work. ${ways} If this change truly cannot be shown, say so in your summary and finish.`;
	}
	if (!input.app) return null;
	const run = await runHarness(sandbox, { ...input.app, env: input.env, script, mode: "check", signal: input.signal });
	if (!run.ok) return null;
	try {
		const result: Record<string, unknown> = Object(JSON.parse(run.text));
		if (result.status === "checked" && result.passed === false) {
			return `[Automatic note] Your demo script at ${SCRIPT_PATH} failed against the app: ${String(result.error).slice(0, 1500)}. Fix the script (or the app) so it runs to the end, then finish.`;
		}
	} catch {
		// An unreadable result is not worth holding the run for.
	}
	return null;
}

// Used when the agent left no script: the app itself, at least, not a page of commands.
const UI_FILES = /\.(tsx|jsx|vue|svelte|astro|html|css|scss|sass|less)$/i;
const DEFAULT_SCRIPT = `export default async ({ page, shot }) => {
	await page.goto("/");
	await page.waitForLoadState("networkidle").catch(() => {});
	await shot("The app after the change");
};`;

export type ProofInput = {
	/** The files this run changed. */
	changed: string[];
	steps: AgentStep[];
	/** The commit the run started from. */
	baseSha: string;
	app?: { startCommand: string; port: number; startTimeoutMs?: number };
	/** The start command and port were read from the repository, not set on the project. */
	appGuessed?: boolean;
	env: Record<string, string>;
	redact(text: string): string;
	signal: AbortSignal;
};

export type Proof = Recording & { kind: "web" | "page" };

type Block = { title: string; text: string };
type Section = { heading: string; blocks: Block[] };

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n[cut]` : text);
const tail = (text: string, max: number) => (text.length > max ? `[cut]\n${text.slice(-max)}` : text);

const escapeHtml = (text: string) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** A page with nothing in it that could run or load: every piece of text is escaped. */
export function proofPage(sections: Section[], redact: (text: string) => string) {
	// Hidden before escaping, which would change a secret and stop it matching.
	const safe = (text: string) => escapeHtml(redact(text));
	const body = sections
		.filter((section) => section.blocks.length > 0)
		.map(
			(section) =>
				`<h2>${safe(section.heading)}</h2>${section.blocks
					.map((block) => `${block.title ? `<h3>${safe(block.title)}</h3>` : ""}<pre>${safe(block.text)}</pre>`)
					.join("")}`,
		)
		.join("");
	return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
body{margin:0;padding:32px 48px;background:#101014;color:#e8e6df;font:16px/1.5 ui-monospace,monospace}
h1{font-size:22px;margin:0 0 8px}h2{font-size:15px;margin:28px 0 8px;color:#f2d366;text-transform:uppercase}
h3{font-size:14px;margin:12px 0 4px;color:#9fd0a8;white-space:pre-wrap;overflow-wrap:anywhere}
pre{margin:0;padding:12px;background:#1b1b22;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
</style><h1>Proof of work, recorded by Prefill</h1>${body}`;
}

async function listedCommands(sandbox: Sandbox) {
	try {
		const value: unknown = JSON.parse(await readText(sandbox, COMMANDS_PATH));
		if (!Array.isArray(value)) return [];
		return value
			.filter((item): item is string => typeof item === "string" && item.trim() !== "")
			.filter((item) => item.length <= MAX_COMMAND_CHARS)
			.slice(0, MAX_COMMANDS);
	} catch {
		return [];
	}
}

const calls = (steps: AgentStep[], name: string) =>
	steps.flatMap((step) =>
		step.toolCalls
			.filter((call) => call.toolName === name)
			.map((call) => ({
				input: Object(call.input) as Record<string, unknown>,
				output: String(step.toolResults.find((result) => result.toolCallId === call.toolCallId)?.output ?? ""),
			})),
	);

const APP_DIR = "/tmp/prefill-record";
const APP_LOG = `${APP_DIR}/app.log`;
const APP_PID = `${APP_DIR}/app.pid`;
const MAX_LOG_CHARS = 4_000;

/** Starts the app in the background, so commands can call it. Null when it is up, else why not. */
async function startApp(sandbox: Sandbox, app: { startCommand: string; port: number; startTimeoutMs?: number }, input: ProofInput) {
	await sandbox.exec(
		`mkdir -p ${APP_DIR} && (setsid sh -c ${shellQuote(app.startCommand)} > ${APP_LOG} 2>&1 < /dev/null & echo $! > ${APP_PID})`,
		{ env: input.env, signal: input.signal, timeoutMs: 30_000 },
	);
	// A compiled project builds on its first start, which takes minutes.
	const seconds = Math.ceil((app.startTimeoutMs ?? 90_000) / 1000);
	const ready = await sandbox.exec(
		`for i in $(seq 1 ${seconds}); do curl -s -o /dev/null --max-time 2 http://localhost:${app.port} && exit 0; sleep 1; done; exit 1`,
		{ signal: input.signal, timeoutMs: seconds * 1000 + 15_000 },
	);
	return ready.exitCode === 0 ? null : "The app did not answer on its port in time.";
}

const appLog = async (sandbox: Sandbox, input: ProofInput) =>
	tail(input.redact((await readText(sandbox, APP_LOG).catch(() => "")).trim()), MAX_LOG_CHARS);

const stopApp = (sandbox: Sandbox) =>
	sandbox.exec(`kill -9 -$(cat ${APP_PID}) 2>/dev/null; true`, { timeoutMs: 10_000 }).catch(() => {});

/**
 * The agent's commands, run again after the work with the app running, and what the server
 * logged meanwhile. Never what the agent ran while working: that is its process, not the product.
 */
export async function commandSection(sandbox: Sandbox, input: ProofInput) {
	const listed = await listedCommands(sandbox);
	const sections: Section[] = [];
	let passed = true;
	if (listed.length === 0) return { passed, sections, asked: false };

	let problem: string | null = null;
	if (input.app) problem = await startApp(sandbox, input.app, input);
	try {
		const blocks: Block[] = [];
		for (const command of listed) {
			if (input.signal.aborted) break;
			const result = await sandbox.exec(command, {
				env: input.env,
				timeoutMs: COMMAND_TIMEOUT_MS,
				signal: input.signal,
			});
			const ok = result.exitCode === 0 && !result.timedOut;
			passed &&= ok;
			const how = result.timedOut ? "timed out" : `exit code ${result.exitCode}`;
			blocks.push({
				title: `$ ${command}  (${how})`,
				// Hidden before cutting, so a cut cannot leave half a secret behind.
				text: tail(input.redact(`${result.stdout}${result.stderr}`.trim()) || "(no output)", MAX_OUTPUT_CHARS),
			});
		}
		sections.push({ heading: "Running it, after the work", blocks });
		if (input.app) {
			const log = await appLog(sandbox, input);
			sections.push({
				heading: "Server log while it ran",
				blocks: [{ title: problem ?? "", text: log || "(nothing logged)" }],
			});
		}
	} finally {
		if (input.app) await stopApp(sandbox);
	}
	return { passed, sections, asked: true };
}

// Files nobody reviews line by line: they would fill the page and hide the change.
const NOISE_PATHS = [
	"*.lock",
	"*-lock.json",
	"*lock.yaml",
	"*.min.js",
	"*.min.css",
	"*.map",
	"*.db",
	"*.sqlite",
	"*.sqlite3",
	"*.eml",
	"*.wasm",
	"vendor/**",
	"node_modules/**",
	"dist/**",
	"target/**",
];
export const diffCommand = (baseSha: string) => {
	const excluded = NOISE_PATHS.map((glob) => shellQuote(`:(exclude,glob)**/${glob}`)).join(" ");
	const paths = `-- . ${excluded}`;
	return `git diff --stat ${shellQuote(baseSha)} ${paths} && git diff ${shellQuote(baseSha)} ${paths}`;
};

const MAX_FILE_DIFF_CHARS = 1_500;

/** One huge file (a bundled script, generated code) must not use up the room the other files need. */
export function capPerFile(diff: string) {
	return diff
		.split(/^(?=diff --git )/m)
		.map((part) => {
			if (part.length <= MAX_FILE_DIFF_CHARS) return part;
			return `${part.slice(0, MAX_FILE_DIFF_CHARS)}\n[this file's diff is cut: ${part.length - MAX_FILE_DIFF_CHARS} more characters]\n`;
		})
		.join("");
}

async function changeSection(sandbox: Sandbox, input: ProofInput): Promise<Section> {
	const result = await sandbox.exec(diffCommand(input.baseSha));
	const text = result.exitCode === 0 ? result.stdout.trim() : "";
	return {
		heading: "Changes",
		blocks: text ? [{ title: "", text: clip(input.redact(capPerFile(text)), MAX_DIFF_CHARS) }] : [],
	};
}

async function pageProof(sandbox: Sandbox, input: ProofInput, note?: string): Promise<Proof> {
	const commands = await commandSection(sandbox, input);
	const sections: Section[] = [
		{ heading: "Note", blocks: note ? [{ title: "", text: note }] : [] },
		...commands.sections,
		await changeSection(sandbox, input),
	];
	const result = await recordPage(sandbox, proofPage(sections, input.redact), input.signal);
	if (result.status === "recorded") result.passed &&= commands.passed;
	return { ...result, kind: "page" };
}

// Nothing to watch: text that is read, not run.
const READ_ONLY_FILES = /(\.(md|mdx|txt|rst|adoc)|(^|\/)(LICENSE|NOTICE|\.gitignore|\.editorconfig))$/i;

export const changesCode = (files: string[]) => files.some((file) => !READ_ONLY_FILES.test(file));

/**
 * A video and screenshots of work that needs seeing: the web app driven by the agent's
 * script, or a page of command output and changes. Null when there is nothing to prove,
 * which is when the agent asked for none and no code changed.
 */
export async function captureProof(sandbox: Sandbox, input: ProofInput): Promise<Proof | null> {
	let script: string | undefined;
	if (input.app) script = await readText(sandbox, SCRIPT_PATH).catch(() => undefined);
	// A changed web page is always shown running, with the agent's script or a plain visit.
	if (input.app && script === undefined && input.changed.some((file) => UI_FILES.test(file))) {
		script = DEFAULT_SCRIPT;
	}
	if (input.app && script !== undefined) {
		const web = await recordChange(sandbox, { ...input.app, script, env: input.env, signal: input.signal });
		if (web.status === "recorded") return { ...web, kind: "web" };
		const why = web.detail.trim() ? `\n${tail(web.detail.trim(), 800)}` : "";
		return pageProof(sandbox, input, `The web app could not be recorded. ${web.message}${why}`);
	}
	const asked = (await listedCommands(sandbox)).length > 0;
	return asked || changesCode(input.changed) ? pageProof(sandbox, input) : null;
}
