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
	web_search: ["Searched the web", "Searching the web"],
	fetch_url: ["Read the page", "Reading a page"],
	find_skills: ["Looked on skills.sh for", "Looking for skills"],
	suggest_skill: ["Suggested the skill", "Checking a skill"],
};

const mark = { working: "blink bg-blue", failed: "bg-red" } as const;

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

function ToolCall({ call, result }: { call: ActivityCall; result: ActivityResult | undefined }) {
	const row = (
		<span className="flex min-w-0 items-center gap-2">
			{result?.isError && <Pixel state="failed" />}
			<span className="shrink-0 font-medium text-foreground">{verbs[call.name]?.[0] ?? call.name}</span>
			{call.name === "todo" ? (
				<span className="text-muted">{call.todos?.filter((item) => item.status === "completed").length ?? 0} of {call.todos?.length ?? 0} done</span>
			) : (
				<span className={`min-w-0 truncate text-muted ${monoLabel.has(call.name) ? "font-mono" : ""}`}>{call.name === "bash" || call.name === "bash_start" ? `$ ${call.label}` : call.label}</span>
			)}
			<Lines call={call} />
		</span>
	);
	// The checklist is shown above the steps, so its call has nothing more to open.
	if (call.name === "todo" || !result?.preview) return <p className="flex pl-4 font-mono text-xs">{row}</p>;
	return (
		<Disclosure defaultOpen={result.isError} summaryClass="w-full font-mono text-xs" summary={row}>
			<pre
				className={`mt-1.5 ml-4 max-h-48 overflow-auto whitespace-pre-wrap break-words border border-border bg-surface p-2 font-mono text-xs ${
					result.isError ? "text-red" : "text-muted"
				}`}
			>
				{result.preview}
			</pre>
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

type Props = {
	chatId: string;
	runId: string;
	active: boolean;
	running: boolean;
	steps: ActivityStep[];
	/** The line that opens and closes the steps. */
	summary: ReactNode;
	/** When the run started, for the clock beside what it is doing. */
	startedAt?: Date | string | null;
};

/** A run's steps as one list, with the step being written at its end. */
export function RunActivity({ chatId, runId, active, running, steps, summary, startedAt }: Props) {
	const live = useLive(chatId, runId, running);
	const saved = live ? steps.find((step) => step.stepIndex === live.stepIndex) : undefined;
	const pending = live && !saved ? live : null;
	const last = steps.at(-1);
	// The closing reply stays visible while the run saves its work. It becomes a message after.
	const closing = running && last && last.calls.length === 0 ? last : undefined;
	const reply =
		pending?.text || (closing ? (live?.stepIndex === closing.stepIndex && live.text) || closing.text : "");

	// One list with one key per step, so a live step turns into the saved one in place.
	const entries = [
		...steps.map((step) => ({ index: step.stepIndex, step, live: null })),
		...(pending ? [{ index: pending.stepIndex, step: null, live: pending }] : []),
	];

	// The newest checklist the agent wrote.
	const checklist = steps
		.flatMap((step) => step.calls)
		.findLast((call): call is ActivityCall & { todos: ActivityTodo[] } => call.name === "todo" && Array.isArray(call.todos))?.todos;

	return (
		<div className="flex flex-col gap-3">
			{checklist && <TodoList items={checklist} active={running} />}
			<Disclosure defaultOpen={active} summaryClass="font-mono text-xs" summary={summary}>
				<ol className="mt-3 ml-1 flex flex-col gap-2 border-l-2 border-border pl-4">
					{entries.map(({ index, step, live: writing }) => {
						const reasoning = step?.reasoning ?? writing?.reasoning;
						return (
							<li key={index} className="appear flex min-w-0 flex-col gap-1.5">
								{reasoning && (
									<Thought text={reasoning} tokens={step?.reasoningTokens ?? 0} live={writing !== null && !writing.text} />
								)}
								{step && step.text && step.calls.length > 0 && <Markdown text={step.text} />}
								{step?.calls.map((call) => {
									const result = step.results.find((r) => r.id === call.id);
									const web = (WEB_TOOLS as readonly string[]).includes(call.name);
									return (
										<Fragment key={call.id}>
											<ToolCall call={call} result={result} />
											{web && result && <Sources result={result} />}
										</Fragment>
									);
								})}
								{writing?.tool && (
									<p className="pl-4 font-mono text-xs text-muted">
										<Doing text={verbs[writing.tool]?.[1] ?? `Preparing ${writing.tool}`} since={startedAt} running={running} />
									</p>
								)}
							</li>
						);
					})}
					{running && !pending && (
						<li className="pl-4 font-mono text-xs text-muted">
							<Doing text={steps.length === 0 ? "Setting up the workspace" : "Working"} since={startedAt} running={running} />
						</li>
					)}
				</ol>
			</Disclosure>
			{reply && <Reply text={reply} live={pending !== null} />}
		</div>
	);
}
