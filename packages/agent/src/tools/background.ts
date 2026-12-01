import type { Sandbox } from "@prefill/sandbox";
import { tool } from "ai";
import { z } from "zod";
import { ToolError } from "../errors";
import { headAndTail, shellQuote } from "../shell";

const DIR = "/tmp/prefill-bg";
const MAX_OUTPUT_CHARS = 20_000;
const MAX_JOBS = 8;
const MAX_WAIT_SECONDS = 60;

type Job = { id: string; command: string; pid: string };

/** A process that ended but was not collected still answers kill -0, so its state is read too. */
const alive = (pid: string) =>
	`{ kill -0 ${pid} 2>/dev/null && [ "$(sed 's/^.*) //' /proc/${pid}/stat 2>/dev/null | cut -c1)" != Z ]; }`;

/**
 * Processes that keep running while the agent works: a dev server, a watcher, a long
 * test run. Each writes to a log file in the sandbox, which the model reads in parts.
 */
export function backgroundTools(sandbox: Sandbox, env?: Record<string, string>) {
	const jobs = new Map<string, Job>();
	let counter = 0;

	const job = (id: string) => {
		const found = jobs.get(id);
		if (!found) {
			const known = [...jobs.keys()].join(", ") || "none started";
			throw new ToolError(`No background process called ${id} (${known}).`);
		}
		return found;
	};
	const files = (id: string) => ({ log: shellQuote(`${DIR}/${id}.log`), exit: shellQuote(`${DIR}/${id}.exit`) });

	/** Running, or the exit code it ended with. */
	async function state(found: Job) {
		const f = files(found.id);
		const result = await sandbox.exec(
			`if ${alive(found.pid)}; then echo running; elif [ -f ${f.exit} ]; then echo "exited $(cat ${f.exit})"; else echo "stopped"; fi`,
		);
		return result.stdout.trim();
	}

	const start = tool({
		description:
			"Start a command that keeps running in the background, such as a dev server, a watcher or a " +
			"long build, and return at once with an id. Read what it prints with bash_output and stop it " +
			"with bash_kill. It runs in the workspace unless you give cwd. The processes stop when the " +
			"run ends.",
		inputSchema: z.object({
			command: z.string().min(1).describe("The shell command to run."),
			cwd: z.string().min(1).optional().describe("Directory to run in. Default: the workspace."),
		}),
		async execute({ command, cwd }) {
			const running = (await Promise.all([...jobs.values()].map(async (j) => ((await state(j)) === "running" ? 1 : 0)))).reduce<number>(
				(sum, n) => sum + n,
				0,
			);
			if (running >= MAX_JOBS) throw new ToolError(`${MAX_JOBS} processes are already running. Stop one with bash_kill first.`);
			const id = `bg${++counter}`;
			const f = files(id);
			// setsid gives the job its own process group, so bash_kill ends its children too.
			const script =
				`mkdir -p ${DIR} && ` +
				`( if command -v setsid >/dev/null 2>&1; then S=setsid; else S=; fi; ` +
				`nohup $S sh -c ${shellQuote(`(\n${command}\n); echo $? > ${DIR}/${id}.exit`)} >${f.log} 2>&1 </dev/null & echo $! )`;
			const result = await sandbox.exec(script, { cwd, env, timeoutMs: 20_000 });
			const pid = result.stdout.trim().split("\n").at(-1) ?? "";
			if (result.exitCode !== 0 || !/^\d+$/.test(pid)) {
				throw new ToolError(`Could not start the process: ${result.stderr.trim() || result.stdout.trim() || "unknown error"}`);
			}
			jobs.set(id, { id, command, pid });
			return `Started ${id}: ${command}\nRead its output with bash_output, stop it with bash_kill.`;
		},
	});

	const output = tool({
		description:
			"Read the output of a background process started with bash_start, and whether it is still " +
			"running. Returns the end of the output. Use `waitSeconds` to give it time to print " +
			"something first, for example while a server starts.",
		inputSchema: z.object({
			id: z.string().min(1).describe("The id bash_start returned."),
			waitSeconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional().describe("Wait this long before reading. Default 0."),
			grep: z.string().min(1).optional().describe("Only return lines that match this regular expression."),
		}),
		async execute({ id, waitSeconds, grep }, { abortSignal }) {
			const found = job(id);
			const f = files(id);
			if (waitSeconds) {
				// Wait only as long as it runs and has printed nothing.
				const command = `i=0; while [ $i -lt ${waitSeconds} ]; do ${alive(found.pid)} || break; [ -s ${f.log} ] && break; sleep 1; i=$((i+1)); done`;
				await sandbox.exec(command, { timeoutMs: (waitSeconds + 10) * 1000, signal: abortSignal });
			}
			const filter = grep ? `| grep -E -e ${shellQuote(grep)} ` : "";
			const result = await sandbox.exec(`cat ${f.log} 2>/dev/null ${filter}| tail -c 200000`);
			const text = headAndTail(result.stdout.trim(), MAX_OUTPUT_CHARS, 0.1);
			return [`${id} (${found.command}): ${await state(found)}`, text || "(no output yet)"].join("\n");
		},
	});

	const kill = tool({
		description: "Stop a background process started with bash_start, and everything it started.",
		inputSchema: z.object({ id: z.string().min(1) }),
		async execute({ id }) {
			const found = job(id);
			const before = await state(found);
			if (before !== "running") return `${id} was not running (${before}).`;
			await sandbox.exec(`kill -TERM -- -${found.pid} 2>/dev/null || kill -TERM ${found.pid} 2>/dev/null; sleep 1; kill -KILL -- -${found.pid} 2>/dev/null; true`);
			return `Stopped ${id}.`;
		},
	});

	return { bash_start: start, bash_output: output, bash_kill: kill };
}
