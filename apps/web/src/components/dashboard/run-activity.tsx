"use client";

import { WEB_TOOLS, webSources } from "@prefill/agent/web-format";
import type { ActivityCall, ActivityResult, ActivityStep, ActivityTodo } from "@prefill/db";
import { Fragment, type ReactNode, useEffect, useRef } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import { formatTokens } from "@/lib/format";
import { Markdown } from "./markdown";
import { TodoList } from "./todo-list";
import { useElapsed } from "./use-elapsed";
import { useLive } from "./use-live";
import { useSmoothText } from "./use-smooth-text";

const verbs: Record<string, [done: string, doing: string]> = {
	list: ["Listed", "Listing files"],
	read: ["Read", "Reading"],
	grep: ["Searched", "Searching"],
	glob: ["Found files", "Finding files"],
	edit: ["Edited", "Editing"],
	multi_edit: ["Edited", "Editing"],
	write: ["Wrote", "Writing"],
	bash: ["Ran", "Preparing a command"],
	bash_start: ["Started", "Starting a process"],
	bash_output: ["Read the output of", "Reading a process"],
	bash_kill: ["Stopped", "Stopping a process"],
	todo: ["Updated the checklist", "Updating the checklist"],
	task: ["Asked a helper to", "Asking a helper"],
	check_app: ["Checked the app", "Preparing a browser check"],
	ask_user: ["Asked you", "Waiting for your answer"],
	web_search: ["Searched the web", "Searching the web"],
	fetch_url: ["Read the page", "Reading a page"],
	find_skills: ["Looked on skills.sh for", "Looking for skills"],
	suggest_skill: ["Added the skill", "Adding a skill"],
};

const mark = { working: "blink bg-blue", failed: "bg-red", done: "bg-subtle" } as const;

function Pixel({ state }: { state: keyof typeof mark }) {
	return <span aria-hidden="true" className={`size-1.5 shrink-0 ${mark[state]}`} />;
}

function Thought({ text, tokens, live }: { text: string; tokens: number; live: boolean }) {
	const shown = useSmoothText(text, live);
	const box = useRef<HTMLParagraphElement>(null);
	// Follows the newest line while the model is thinking.
	useEffect(() => {
		if (live && shown && box.current) box.current.scrollTop = box.current.scrollHeight;
	}, [shown, live]);

	return (
		<Disclosure
			defaultOpen={live}
			summaryClass="font-mono text-xs"
			summary={
				live ? (
					<span className="flex items-center gap-2">
						Thinking <Pixel state="working" />
					</span>
				) : (
					`Thought${tokens > 0 ? ` · ${formatTokens(tokens)} tokens` : ""}`
				)
			}
		>
			<p
				ref={box}
				className="relative mt-1.5 ml-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-border pl-3 text-sm text-muted"
			>
				{shown}
			</p>
		</Disclosure>
	);
}

/** What a command is printing right now, following the newest line like a terminal. */
function LiveOutput({ text }: { text: string }) {
	const box = useRef<HTMLPreElement>(null);
	useEffect(() => {
		if (box.current) box.current.scrollTop = box.current.scrollHeight;
	}, [text]);
	return (
		<pre
			ref={box}
			aria-label="Command output"
			className="max-h-56 overflow-auto whitespace-pre-wrap break-words border border-border bg-surface p-3 font-mono text-xs text-muted"
		>
			{text}
		</pre>
	);
}

const monoLabel = new Set(["bash", "bash_start", "grep", "glob"]);

/** `+3 −1` after a change to a file, like a diff summary. */
function Lines({ call }: { call: ActivityCall }) {
	if (!call.added && !call.removed) return null;
	return (
		<span className="flex shrink-0 gap-1.5 font-mono">
			{!!call.added && <span className="text-green">+{call.added}</span>}
			{!!call.removed && <span className="text-red">−{call.removed}</span>}
		</span>
	);
}

/** The first line of a command's output, as Claude Code shows it under the command. */
function outcome(call: ActivityCall, result: ActivityResult | undefined) {
	if (!result) return null;
	const lines = result.preview.split("\n").filter((line) => line.trim() !== "");
	if (result.isError) return lines[0] ?? "Failed";
	if (call.name !== "bash" && call.name !== "bash_output") return null;
	if (lines.length === 0) return "(no output)";
	return lines.length > 1 ? `${lines[0]} … +${lines.length - 1} more` : lines[0];
}

function ToolCall({ call, result }: { call: ActivityCall; result: ActivityResult | undefined }) {
	const row = (
		<span className="flex min-w-0 items-center gap-2">
			<Pixel state={result?.isError ? "failed" : result ? "done" : "working"} />
			<span className="shrink-0 font-medium text-foreground">{verbs[call.name]?.[0] ?? call.name}</span>
			{call.name === "todo" ? (
				<span className="text-muted">{call.todos?.filter((item) => item.status === "completed").length ?? 0} of {call.todos?.length ?? 0} done</span>
			) : (
				<span className={`min-w-0 truncate text-muted ${monoLabel.has(call.name) ? "font-mono" : ""}`}>{call.name === "bash" || call.name === "bash_start" ? `$ ${call.label}` : call.label}</span>
			)}
			<Lines call={call} />
		</span>
	);
	const line = outcome(call, result);
	// The checklist is shown above the steps, so its call has nothing more to open.
	if (call.name === "todo" || !result?.preview) return <p className="flex pl-4 font-mono text-xs">{row}</p>;
	return (
		<div className="flex min-w-0 flex-col">
			<Disclosure defaultOpen={result.isError} summaryClass="w-full font-mono text-xs" summary={row}>
				<pre
					className={`mt-1.5 ml-4 max-h-48 overflow-auto whitespace-pre-wrap break-words border border-border bg-surface p-2 font-mono text-xs ${
						result.isError ? "text-red" : "text-muted"
					}`}
				>
					{result.preview}
				</pre>
			</Disclosure>
			{/* Failures open their output instead, so this line would repeat it. */}
			{line && !result.isError && (
				<p className="truncate pl-6 font-mono text-xs text-subtle">
					<span aria-hidden="true">⎿ </span>
					{line}
				</p>
			)}
		</div>
	);
}

type Entry = { call: ActivityCall; result: ActivityResult | undefined };

const categories: [label: (n: number) => string, names: string[]][] = [
	[(n) => `read ${n} ${n === 1 ? "file" : "files"}`, ["read"]],
	[(n) => `listed ${n} ${n === 1 ? "folder" : "folders"}`, ["list"]],
	[(n) => `searched ${n === 1 ? "once" : `${n} times`}`, ["grep", "glob"]],
	[(n) => `edited ${n} ${n === 1 ? "file" : "files"}`, ["edit", "multi_edit", "write"]],
	[(n) => `ran ${n} ${n === 1 ? "command" : "commands"}`, ["bash", "bash_start", "bash_output", "bash_kill"]],
	[(n) => `asked ${n} ${n === 1 ? "helper" : "helpers"}`, ["task"]],
	[(n) => (n === 1 ? "checked the app" : `checked the app ${n} times`), ["check_app"]],
	[(n) => (n === 1 ? "asked you a question" : `asked you ${n} questions`), ["ask_user"]],
	[(n) => `searched the web${n > 1 ? ` ${n} times` : ""}`, ["web_search"]],
	[(n) => `read ${n} ${n === 1 ? "page" : "pages"}`, ["fetch_url"]],
	[() => "worked with skills", ["find_skills", "suggest_skill"]],
];

/** "Read 3 files, edited 2 files, ran a command": what a run of tool calls did, in plain words. */
function describe(entries: Entry[]) {
	const parts: string[] = [];
	for (const [label, names] of categories) {
		const matching = entries.filter((entry) => names.includes(entry.call.name));
		// Edits to one file count once.
		const count = names.includes("edit") ? new Set(matching.map((entry) => entry.call.label)).size : matching.length;
		if (count > 0) parts.push(label(count));
	}
	const other = entries.filter((entry) => !categories.some(([, names]) => names.includes(entry.call.name))).length;
	if (other > 0) parts.push(`used ${other} ${other === 1 ? "tool" : "tools"}`);
	const text = parts.join(", ");
	return text.charAt(0).toUpperCase() + text.slice(1);
}

type Part =
	| { kind: "thought"; key: string; text: string; tokens: number }
	| { kind: "call"; key: string; entry: Entry };

/**
 * One stretch of work, from one thing the agent said to the next: every thought and tool call
 * in it, folded into a single grey line ("Ran 12 commands, read 4 files") that opens to the rows.
 */
function WorkGroup({ parts }: { parts: Part[] }) {
	const entries = parts.flatMap((part) => (part.kind === "call" ? [part.entry] : []));
	const thoughts = parts.length - entries.length;
	const failed = entries.some((entry) => entry.result?.isError);
	const working = entries.some((entry) => !entry.result);
	const summary = describe(entries) || (thoughts > 0 ? "Thought it through" : "Worked");
	return (
		<Disclosure
			summaryClass="font-mono text-[13px]"
			summary={
				<span className="flex items-center gap-2">
					{(failed || working) && <Pixel state={failed ? "failed" : "working"} />}
					<span>{summary}</span>
					{entries.length > 0 && thoughts > 0 && <span className="text-subtle">· {thoughts === 1 ? "1 thought" : `${thoughts} thoughts`}</span>}
				</span>
			}
		>
			<div className="mt-1.5 ml-1 flex max-h-96 flex-col gap-1.5 overflow-y-auto border-l-2 border-border pl-3">
				{parts.map((part) =>
					part.kind === "thought" ? (
						<Thought key={part.key} text={part.text} tokens={part.tokens} live={false} />
					) : (
						<Fragment key={part.key}>
							<ToolCall call={part.entry.call} result={part.entry.result} />
							{part.entry.result && (WEB_TOOLS as readonly string[]).includes(part.entry.call.name) && (
								<Sources result={part.entry.result} />
							)}
						</Fragment>
					),
				)}
			</div>
		</Disclosure>
	);
}

const WRITING = new Set(["edit", "multi_edit", "write"]);

/** The files a run changed with how many lines, like the summary Codex ends a run with. */
function Changed({ steps }: { steps: ActivityStep[] }) {
	const files = new Map<string, { added: number; removed: number }>();
	for (const step of steps) {
		for (const call of step.calls) {
			if (!WRITING.has(call.name)) continue;
			if (step.results.some((r) => r.id === call.id && r.isError)) continue;
			const entry = files.get(call.label) ?? { added: 0, removed: 0 };
			entry.added += call.added ?? 0;
			entry.removed += call.removed ?? 0;
			files.set(call.label, entry);
		}
	}
	if (files.size === 0) return null;
	const added = [...files.values()].reduce((sum, f) => sum + f.added, 0);
	const removed = [...files.values()].reduce((sum, f) => sum + f.removed, 0);
	return (
		<Disclosure
			className="border border-border bg-surface px-3 py-2"
			summaryClass="w-full font-mono text-xs"
			summary={
				<span className="flex items-center gap-3">
					<span className="font-medium text-foreground">
						Changed {files.size} {files.size === 1 ? "file" : "files"}
					</span>
					{added > 0 && <span className="text-green">+{added}</span>}
					{removed > 0 && <span className="text-red">−{removed}</span>}
				</span>
			}
		>
			<ul className="mt-2 flex flex-col gap-1 font-mono text-xs">
				{[...files].map(([name, change]) => (
					<li key={name} className="flex items-center gap-2">
						<span className="min-w-0 flex-1 truncate text-muted">{name}</span>
						{change.added > 0 && <span className="text-green">+{change.added}</span>}
						{change.removed > 0 && <span className="text-red">−{change.removed}</span>}
					</li>
				))}
			</ul>
		</Disclosure>
	);
}

/** What the agent is doing right now, with the time it has taken. */
function Doing({ text, since, running }: { text: string; since: Date | string | null | undefined; running: boolean }) {
	const elapsed = useElapsed(since, running);
	return (
		<span className="flex items-center gap-2">
			<Pixel state="working" />
			{text}
			{elapsed && <span className="text-subtle">{elapsed}</span>}
		</span>
	);
}

/** The pages a web search or page read brought back, as links. */
function Sources({ result }: { result: ActivityResult }) {
	const sources = result.isError ? [] : webSources(result.preview);
	if (sources.length === 0) return null;
	return (
		<ul aria-label="Sources" className="flex flex-col gap-1 pl-4 text-xs">
			{sources.map((source, index) => (
				// The same page can come back twice, so the position is part of the key.
				<li key={`${index}:${source.url}`} className="min-w-0 truncate">
					<a
						href={source.url}
						target="_blank"
						rel="noreferrer nofollow"
						className="text-muted underline hover:text-foreground"
					>
						{source.title || source.url}
					</a>
					<span className="font-mono text-subtle"> {URL.parse(source.url)?.hostname}</span>
				</li>
			))}
		</ul>
	);
}

function Reply({ text, live }: { text: string; live: boolean }) {
	const shown = useSmoothText(text, live);
	return <Markdown text={shown} />;
}

/** A message the user sent while the agent worked. It goes in before step number `step`. */
export type SteeredItem = { id: string; step: number; node: ReactNode };

type Props = {
	chatId: string;
	runId: string;
	active: boolean;
	running: boolean;
	steps: ActivityStep[];
	/** Messages the agent read mid-run, placed among the steps where it read them. */
	steered?: SteeredItem[];
	/** The line that opens and closes the steps. */
	summary: ReactNode;
	/** When the run started, for the clock beside what it is doing. */
	startedAt?: Date | string | null;
};

type Item =
	| { kind: "thought"; key: string; text: string; tokens: number; live: boolean }
	| { kind: "text"; key: string; text: string }
	| { kind: "work"; key: string; parts: Part[] }
	| { kind: "steered"; key: string; node: ReactNode };

/** A run as a conversation: what the agent said, with its tool calls folded between. */
export function RunActivity({ chatId, runId, active, running, steps, steered = [], summary, startedAt }: Props) {
	const live = useLive(chatId, runId, running);
	const saved = live ? steps.find((step) => step.stepIndex === live.stepIndex) : undefined;
	const pending = live && !saved ? live : null;
	const last = steps.at(-1);
	// The closing reply stays visible while the run saves its work. It becomes a message after.
	const closing = running && last && last.calls.length === 0 ? last : undefined;
	const reply =
		pending?.text || (closing ? (live?.stepIndex === closing.stepIndex && live.text) || closing.text : "");

	// The newest checklist the agent wrote.
	const checklist = steps
		.flatMap((step) => step.calls)
		.findLast((call): call is ActivityCall & { todos: ActivityTodo[] } => call.name === "todo" && Array.isArray(call.todos))?.todos;

	const items: Item[] = [];
	// What the user said goes where the agent read it, so what follows is the agent's answer to it.
	const waiting = [...steered].sort((a, b) => a.step - b.step);
	const placeSteered = (before: number) => {
		while (waiting[0] && waiting[0].step <= before) {
			const sent = waiting.shift();
			if (sent) items.push({ kind: "steered", key: `s${sent.id}`, node: sent.node });
		}
	};
	for (const step of steps) {
		placeSteered(step.stepIndex);
		// Thoughts and calls join the stretch of work in progress; only words to the user end it.
		const add = (part: Part) => {
			const tail = items.at(-1);
			if (tail?.kind === "work") tail.parts.push(part);
			else items.push({ kind: "work", key: `w${step.stepIndex}:${part.key}`, parts: [part] });
		};
		if (step.reasoning && step.calls.some((call) => call.name !== "todo")) {
			add({ kind: "thought", key: `t${step.stepIndex}`, text: step.reasoning, tokens: step.reasoningTokens });
		} else if (step.reasoning) {
			items.push({ kind: "thought", key: `t${step.stepIndex}`, text: step.reasoning, tokens: step.reasoningTokens, live: false });
		}
		if (step.text && step.calls.length > 0) items.push({ kind: "text", key: `x${step.stepIndex}`, text: step.text });
		for (const call of step.calls) {
			// The checklist has its own card above.
			if (call.name === "todo") continue;
			add({ kind: "call", key: `c${step.stepIndex}:${call.id}`, entry: { call, result: step.results.find((r) => r.id === call.id) } });
		}
	}
	// The agent read these after the last saved step, so its live thinking comes after them.
	placeSteered(Number.POSITIVE_INFINITY);
	if (pending?.reasoning) items.push({ kind: "thought", key: `t${pending.stepIndex}`, text: pending.reasoning, tokens: 0, live: !pending.text });

	return (
		<div className="flex flex-col gap-3">
			{checklist && <TodoList items={checklist} active={running} />}
			{items.map((item) => (
				<div key={item.key} className="appear min-w-0">
					{item.kind === "thought" && <Thought text={item.text} tokens={item.tokens} live={item.live} />}
					{item.kind === "text" && <Markdown text={item.text} />}
					{item.kind === "work" && <WorkGroup parts={item.parts} />}
					{item.kind === "steered" && item.node}
				</div>
			))}
			{running && pending?.output && <LiveOutput text={pending.output} />}
			{running && (
				<p className="font-mono text-xs text-muted">
					<Doing
						text={pending?.tool ? (verbs[pending.tool]?.[1] ?? `Preparing ${pending.tool}`) : steps.length === 0 ? "Setting up the workspace" : "Working"}
						since={startedAt}
						running={running}
					/>
				</p>
			)}
			{!active && <Changed steps={steps} />}
			{reply && <Reply text={reply} live={pending !== null} />}
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1">{summary}</div>
		</div>
	);
}
