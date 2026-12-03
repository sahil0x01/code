import { randomBytes } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agent37Template } from "../image/agent37.mjs";
import { findImageDir } from "./image-dir";
import {
	type CreateSandboxOptions,
	DEFAULT_EXEC_TIMEOUT_MS,
	type ExecOptions,
	type ExecResult,
	MAX_OUTPUT_BYTES,
	type Sandbox,
	type SandboxDriver,
	SandboxCapacityError,
	SandboxError,
} from "./types";

const API = "https://api.agent37.com/v1";
const EXEC_API = "https://sandbox.agent37.app/v1";
const DEFAULT_WORKDIR = "/home/node/workspace";
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LABEL = "prefill";
// The smallest shape on offer, with the disk raised so Rust and Node builds fit. Disk does not count against the memory quota.
const RESOURCES = { cpu: 2, memory: 4, disk: 12 };
// A sleeping sandbox is billed for its disk only. This catches one whose worker died.
const IDLE_SECONDS = 300;
// The exec call gives up after 15 minutes while the command keeps going.
const MAX_EXEC_MS = 14 * 60_000;
// One argument to `sh -c` cannot pass 128 KB.
const MAX_SCRIPT_BYTES = 120_000;
const WRITE_CHUNK_BYTES = 60_000;
// Becomes 400 KB of base64, inside the 512 KB output limit.
const READ_CHUNK_BYTES = 300_000;
const RETRIES = 4;
// How often a running command's new output is fetched, and the most one fetch brings.
const WATCH_EVERY_MS = 2000;
const WATCH_CHUNK_BYTES = 40_000;
// A whole file read or write is tried this many more times after a gateway timeout.
const FILE_RETRIES = 2;

export type Agent37Options = {
	apiKey: string;
	/** The template with git and node; see `agent37Templates`. */
	template: string;
	fetcher?: typeof fetch;
	/** The first wait before trying a busy service again. It doubles each time. */
	retryMs?: number;
	/**
	 * A "vm" is a whole machine with its own kernel, the only type that can run a Docker daemon,
	 * at 2.5 times the price of "default". Fixed when a sandbox is made. Defaults to "vm".
	 */
	instanceType?: Agent37InstanceType;
};

export type Agent37InstanceType = "default" | "vm" | "performance";

// Containers keep their data on the billed disk, as Agent37 asks of a Docker host.
const DOCKER_DATA = "/home/node/docker";
// Starts the daemon in the background and waits for it. Images made before Docker was added have
// no daemon, and then nothing is started.
// The VM's kernel is modular and Agent37 puts its modules in the image, but nothing loads them: bridge
// networking and iptables fail until they are. The socket belongs to the group node, since the exec
// call starts commands without the user's other groups.
const DOCKER_MODULES =
	"overlay bridge br_netfilter veth nf_tables nft_compat nft_chain_nat nf_nat nf_conntrack xt_conntrack xt_MASQUERADE xt_addrtype xt_nat xt_mark ip_tables iptable_nat";
const START_DOCKER = [
	`command -v dockerd >/dev/null 2>&1 || exit 0`,
	`if command -v modprobe >/dev/null 2>&1; then for m in ${DOCKER_MODULES}; do modprobe "$m" 2>/dev/null; done; fi`,
	`mkdir -p ${DOCKER_DATA} && chown node:node ${DOCKER_DATA}`,
	`(setsid dockerd --group node --data-root ${DOCKER_DATA} >/var/log/dockerd.log 2>&1 </dev/null &)`,
	`for i in $(seq 1 60); do docker info >/dev/null 2>&1 && exit 0; sleep 1; done`,
	`exit 0`,
].join("\n");

export class Agent37Error extends SandboxError {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
	) {
		super(`Agent37 refused the request (${status} ${code}): ${message}`);
		this.name = "Agent37Error";
	}
}

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

type Connection = Pick<Agent37Options, "apiKey" | "fetcher" | "retryMs">;

type Request = { method: string; url: string; body?: unknown; timeoutMs?: number; signal?: AbortSignal };

async function once<T>({ apiKey, fetcher = fetch }: Connection, request: Request): Promise<T> {
	const signals = [AbortSignal.timeout(request.timeoutMs ?? 60_000), ...(request.signal ? [request.signal] : [])];
	const response = await fetcher(request.url, {
		method: request.method,
		headers: {
			...(request.url.startsWith(EXEC_API)
				? { "x-agent37-key": apiKey }
				: { authorization: `Bearer ${apiKey}` }),
			...(request.body !== undefined && { "content-type": "application/json" }),
		},
		body: request.body === undefined ? undefined : JSON.stringify(request.body),
		signal: AbortSignal.any(signals),
	});
	const data = (await response.json().catch(() => ({}))) as { error?: string | { code?: string; message?: string } };
	if (!response.ok) {
		// The exec host answers with a plain string, the rest with an object.
		const error = typeof data.error === "string" ? { code: data.error } : (data.error ?? {});
		throw new Agent37Error(response.status, error.code ?? "unknown", error.message ?? response.statusText);
	}
	return data as T;
}

// Only refusals that mean nothing happened are tried again. A 504 means the command is still
// running.
const isBusy = (error: unknown) =>
	error instanceof Agent37Error &&
	(error.status === 429 || (error.status !== 504 && ["try_again", "no_capacity"].includes(error.code)));

async function call<T>(connection: Connection, request: Request): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await once<T>(connection, request);
		} catch (error) {
			if (attempt >= RETRIES || !isBusy(error) || request.signal?.aborted) throw error;
			await new Promise((resolve) => setTimeout(resolve, (connection.retryMs ?? 500) * 2 ** attempt));
		}
	}
}

type ExecReply = { exit_code: number; stdout: string; stderr: string; truncated: boolean };

class Agent37Sandbox implements Sandbox {
	private destroyed = false;

	constructor(
		readonly id: string,
		readonly workdir: string,
		private connection: Connection,
	) {}

	run(script: string, timeoutMs: number, signal?: AbortSignal, user?: "root") {
		if (Buffer.byteLength(script) > MAX_SCRIPT_BYTES) {
			throw new SandboxError("The command is too long for this sandbox. Put it in a file and run that.");
		}
		return call<ExecReply>(this.connection, {
			method: "POST",
			url: `${EXEC_API}/instances/${this.id}/exec`,
			// The name makes a repeated request the same command, not a second one.
			body: { command: script, name: randomBytes(12).toString("hex"), ...(user && { user }) },
			timeoutMs,
			signal,
		});
	}

	async exec(command: string, options: ExecOptions = {}): Promise<ExecResult> {
		const exports = Object.entries(options.env ?? {}).map(([name, value]) => {
			if (!ENV_NAME.test(name)) throw new SandboxError(`Invalid environment variable name: ${name}`);
			return `export ${name}=${quote(value)}`;
		});
		const stopped = (timedOut: boolean): ExecResult => ({
			exitCode: timedOut ? 137 : 130,
			stdout: "",
			stderr: timedOut ? "" : "aborted",
			timedOut,
			truncated: false,
		});
		if (options.signal?.aborted) return stopped(false);

		const tag = randomBytes(8).toString("hex");
		const pidFile = `/tmp/.pf-pid-${tag}`;
		let stdin = "";
		if (options.input !== undefined) {
			const file = `/tmp/.pf-in-${tag}`;
			await this.writeFile(file, options.input);
			stdin = ` < ${file}`;
		}
		const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_EXEC_TIMEOUT_MS, MAX_EXEC_MS);
		// To be watched, output goes to files that are read while the command runs, and is
		// printed again at the end so the result is the same as without watching.
		const watched = options.onOutput !== undefined;
		const outFile = `/tmp/.pf-out-${tag}`;
		const errFile = `/tmp/.pf-err-${tag}`;
		// Its own process group, so a timeout can end everything the command started.
		const script = [
			...exports,
			`cd ${quote(options.cwd ?? this.workdir)} || exit 126`,
			`setsid -w sh -c 'echo $$ > "$0"; exec sh -c "$1"' ${pidFile} ${quote(command)}${stdin}${
				watched ? ` > ${outFile} 2> ${errFile}` : ""
			}`,
			"code=$?",
			...(watched ? [`cat ${outFile}; cat ${errFile} >&2`, `rm -f ${outFile} ${errFile}`] : []),
			`rm -f ${pidFile} /tmp/.pf-in-${tag}`,
			"exit $code",
		].join("\n");

		const interrupt = new AbortController();
		let why: "timeout" | "abort" | undefined;
		const stop = (reason: "timeout" | "abort") => {
			why ??= reason;
			interrupt.abort();
		};
		const timer = setTimeout(() => stop("timeout"), timeoutMs);
		const onAbort = () => stop("abort");
		options.signal?.addEventListener("abort", onAbort, { once: true });

		const watching = new AbortController();
		const watcher = watched ? this.watch(outFile, errFile, options.onOutput, watching.signal) : undefined;
		try {
			const reply = await this.run(script, timeoutMs + 30_000, interrupt.signal);
			return {
				exitCode: reply.exit_code,
				stdout: reply.stdout,
				stderr: reply.stderr,
				timedOut: false,
				truncated: reply.truncated,
			};
		} catch (error) {
			if (!why) {
				if (error instanceof SandboxError) throw error;
				throw new SandboxError(`Agent37 command failed: ${error instanceof Error ? error.message : String(error)}`, {
					cause: error,
				});
			}
			// Dropping the request does not stop the command.
			// The shell on Debian does not accept "--" before a process group.
			await this.run(`kill -9 "-$(cat ${pidFile})"; rm -f ${pidFile}`, 20_000).catch(() => {});
			return stopped(why === "timeout");
		} finally {
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", onAbort);
			watching.abort();
			await watcher;
			if (watched) await this.run(`rm -f ${outFile} ${errFile}`, 20_000).catch(() => {});
		}
	}

	/** Fetches what the command has printed so far, again and again, until told to stop. */
	private async watch(
		outFile: string,
		errFile: string,
		onOutput: ((text: string) => void) | undefined,
		signal: AbortSignal,
	) {
		const at = [0, 0];
		const decoders = [new StringDecoder("utf8"), new StringDecoder("utf8")];
		const part = (file: string, from: number) =>
			`tail -c +${from + 1} ${file} 2>/dev/null | head -c ${WATCH_CHUNK_BYTES} | base64 -w0; echo`;
		while (!signal.aborted) {
			await new Promise<void>((resolve) => {
				const done = () => {
					clearTimeout(wait);
					signal.removeEventListener("abort", done);
					resolve();
				};
				const wait = setTimeout(done, WATCH_EVERY_MS);
				signal.addEventListener("abort", done, { once: true });
			});
			if (signal.aborted) return;
			try {
				const reply = await this.run(`${part(outFile, at[0] ?? 0)}\n${part(errFile, at[1] ?? 0)}`, 15_000, signal);
				const lines = reply.stdout.split("\n");
				for (const index of [0, 1] as const) {
					const bytes = Buffer.from(lines[index]?.trim() ?? "", "base64");
					if (bytes.length === 0) continue;
					at[index] = (at[index] ?? 0) + bytes.length;
					const text = decoders[index]?.write(bytes);
					if (text) onOutput?.(text);
				}
			} catch {
				// Watching is a courtesy: a missed fetch is made up for by the next one.
			}
		}
	}

	private resolve(filePath: string) {
		return path.posix.resolve(this.workdir, filePath);
	}

	/**
	 * A file read or write, done again from the start when the gateway times out (504). Unlike a
	 * command, these are safe to repeat: reads change nothing, and each try writes a new part file.
	 */
	private async again<T>(work: () => Promise<T>): Promise<T> {
		for (let attempt = 0; ; attempt++) {
			try {
				return await work();
			} catch (error) {
				const timedOut = error instanceof Agent37Error && error.status === 504;
				if (attempt >= FILE_RETRIES || !timedOut) throw error;
				await new Promise((resolve) => setTimeout(resolve, (this.connection.retryMs ?? 500) * 2 ** attempt));
			}
		}
	}

	private async checked(script: string, action: string) {
		const reply = await this.run(script, 60_000);
		if (reply.exit_code !== 0) throw new SandboxError(`${action} failed: ${reply.stderr.trim()}`);
		return reply.stdout;
	}

	// There is no file API for a plain sandbox, so files travel through commands as base64.
	readFile(requested: string): Promise<Uint8Array> {
		return this.again(() => this.readOnce(requested));
	}

	private async readOnce(requested: string): Promise<Uint8Array> {
		const file = quote(this.resolve(requested));
		const action = `Reading ${requested}`;
		const size = Number((await this.checked(`wc -c < ${file}`, action)).trim());
		if (size > MAX_OUTPUT_BYTES) {
			throw new SandboxError(`${action} failed: the file is larger than ${MAX_OUTPUT_BYTES} bytes`);
		}
		const chunks: Buffer[] = [];
		for (let at = 0; at < size; at += READ_CHUNK_BYTES) {
			const part = await this.checked(`tail -c +${at + 1} -- ${file} | head -c ${READ_CHUNK_BYTES} | base64`, action);
			chunks.push(Buffer.from(part, "base64"));
		}
		return new Uint8Array(Buffer.concat(chunks));
	}

	writeFile(requested: string, content: string | Uint8Array): Promise<void> {
		return this.again(() => this.writeOnce(requested, content));
	}

	private async writeOnce(requested: string, content: string | Uint8Array): Promise<void> {
		const target = this.resolve(requested);
		const file = quote(target);
		const data = Buffer.from(content);
		const action = `Writing ${requested}`;
		// Collected beside the target first, so a failure never leaves half a file.
		const part = quote(`/tmp/.pf-write-${randomBytes(8).toString("hex")}`);
		let at = 0;
		do {
			const chunk = data.subarray(at, at + WRITE_CHUNK_BYTES).toString("base64");
			await this.checked(`printf %s '${chunk}' | base64 -d ${at === 0 ? ">" : ">>"} ${part}`, action);
			at += WRITE_CHUNK_BYTES;
		} while (at < data.length);
		// `cat` keeps an existing file's permissions.
		await this.checked(`mkdir -p -- "$(dirname -- ${file})" && cat ${part} > ${file} && rm -f ${part}`, action);
	}

	async destroy(): Promise<void> {
		if (this.destroyed) return;
		try {
			await call(this.connection, { method: "DELETE", url: `${API}/instances/${this.id}` });
		} catch (error) {
			if (!(error instanceof Agent37Error && error.status === 404)) throw error;
		}
		this.destroyed = true;
	}
}

const NO_ROOM = ["instance_limit_reached", "capacity_unavailable", "no_capacity", "try_again"];

export class Agent37Driver implements SandboxDriver {
	readonly name = "agent37";

	constructor(private options: Agent37Options) {}

	async create(options: CreateSandboxOptions = {}): Promise<Sandbox> {
		const workdir = options.workdir ?? DEFAULT_WORKDIR;
		const network =
			options.network === "none"
				? "deny-all"
				: options.allowedDomains
					? { allow: options.allowedDomains }
					: "allow-all";
		let id: string;
		try {
			({ id } = await call<{ id: string }>(this.options, {
				method: "POST",
				url: `${API}/instances`,
				// Waits until the machine is up.
				timeoutMs: 5 * 60_000,
				body: {
					// For this driver an image is the name of another template.
					template: options.image ?? this.options.template,
					type: this.options.instanceType ?? "vm",
					resources: RESOURCES,
					network,
					name: LABEL,
					metadata: { app: LABEL },
					auto_sleep: true,
					idle_timeout_seconds: IDLE_SECONDS,
				},
			}));
		} catch (error) {
			const full = error instanceof Agent37Error && NO_ROOM.includes(error.code);
			const Failure = full ? SandboxCapacityError : SandboxError;
			const reason = error instanceof Error ? error.message : String(error);
			throw new Failure(`Could not create an Agent37 sandbox: ${reason}`, { cause: error });
		}
		const sandbox = new Agent37Sandbox(id, workdir, this.options);
		try {
			const made = await sandbox.run(`mkdir -p -- ${quote(workdir)}`, 2 * 60_000);
			if (made.exit_code !== 0) throw new SandboxError(`Cannot create ${workdir}: ${made.stderr.trim()}`);
			// A failure here leaves a sandbox without Docker, which the agent finds out with docker info.
			if ((this.options.instanceType ?? "vm") !== "default") {
				await sandbox.run(START_DOCKER, 2 * 60_000, undefined, "root").catch(() => {});
			}
		} catch (error) {
			await sandbox.destroy().catch(() => {});
			throw error;
		}
		return sandbox;
	}
}

type Listed = { id: string; created: number; metadata?: Record<string, unknown> | null };

/** Deletes sandboxes of ours older than any run can be, left behind by a worker that died. */
export async function destroyStaleAgent37(options: Connection & { olderThanMs: number; now?: number }) {
	const { data } = await call<{ data: Listed[] }>(options, { method: "GET", url: `${API}/instances` });
	const cutoff = (options.now ?? Date.now()) - options.olderThanMs;
	// "created" is in seconds. Anything not labelled as ours is left alone.
	const stale = data.filter((box) => box.metadata?.app === LABEL && box.created * 1000 < cutoff);
	let removed = 0;
	const failed: string[] = [];
	for (const box of stale) {
		try {
			await call(options, { method: "DELETE", url: `${API}/instances/${box.id}` });
			removed++;
		} catch (error) {
			failed.push(error instanceof Error ? error.message : String(error));
		}
	}
	return { removed, failed };
}

/** The names the build script gives the two images. Reads the Dockerfiles. */
export function agent37Templates() {
	const dir = findImageDir(path.dirname(fileURLToPath(import.meta.url)));
	return { plain: agent37Template(dir, "plain").name, browser: agent37Template(dir, "browser").name };
}
