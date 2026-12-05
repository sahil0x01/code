import {
	getChatForUser,
	listAttachments,
	listMessages,
	listOverlaps,
	listRunActivity,
	listRunQuestions,
	listRuns,
	getModelSource,
	listConnections,
	listProjectSkills,
	getProjectContext,
	MAX_CONTEXT_CHARS,
} from "@prefill/db";
import { readSuggestion, SUGGEST_SKILL, type SkillSuggestion } from "@prefill/agent/skill-format";
import { isImage } from "@prefill/models/media";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AutoRefresh } from "@/components/dashboard/auto-refresh";
import { BrowserPanel } from "@/components/dashboard/browser-panel";
import { ChangesPanel } from "@/components/dashboard/changes-panel";
import { ChatThread } from "@/components/dashboard/chat-thread";
import { ChatWorkspace } from "@/components/dashboard/chat-workspace";
import { FileBrowser } from "@/components/dashboard/file-browser";
import { NotesPanel } from "@/components/dashboard/notes-panel";
import { MarkSeen } from "@/components/dashboard/mark-seen";
import { Markdown } from "@/components/dashboard/markdown";
import { PullBar } from "@/components/dashboard/pull-bar";
import { RunPanel } from "@/components/dashboard/run-panel";
import { SkillSuggestions } from "@/components/dashboard/skill-suggestions";
import { Disclosure } from "@/components/ui/disclosure";
import { DEFAULT_REASONING, ownModelOptions, paidOwnKeys, startingModel } from "@/lib/chat";
import { formatCost } from "@/lib/format";
import { db } from "@/server/db";
import { recordingStore } from "@/server/recordings";
import { requireSession } from "@/server/session";
import { ChatTitle } from "./chat-title";
import { DeleteChatButton } from "./delete-chat-button";
import { MessageForm } from "./message-form";

export const metadata = { title: "Chat" };

// Older runs show their summary; their steps are only loaded for the latest few.
const RUNS_WITH_ACTIVITY = 5;

type Message = Awaited<ReturnType<typeof listMessages>>[number];

type Attached = Awaited<ReturnType<typeof listAttachments>>[number];

function AttachedFiles({ files }: { files: Attached[] }) {
	return (
		<ul className="mt-2 flex flex-wrap gap-2">
			{files.map((file) => (
				<li key={file.id}>
					<a href={`/api/attachments/${file.id}`} target="_blank" rel="noreferrer" className="block">
						{isImage(file.mediaType) ? (
							// A private file behind sign-in, which the image optimiser cannot fetch.
							// eslint-disable-next-line @next/next/no-img-element
							<img
								src={`/api/attachments/${file.id}`}
								alt={file.name}
								className="max-h-40 max-w-60 border border-border"
							/>
						) : (
							<span className="block border border-border bg-surface px-2 py-1 font-mono text-xs underline">
								{file.name}
							</span>
						)}
					</a>
				</li>
			))}
		</ul>
	);
}

/** When the agent read a message sent while it worked. */
function steeredNote(step: number | null) {
	if (step === null || step === 0) return "You steered the agent before its first step";
	return `You steered the agent after step ${step}`;
}

function MessageView({ message, files = [] }: { message: Message; files?: Attached[] }) {
	const sent = message.createdAt.toLocaleString("en");
	if (message.role === "user") {
		const bubble = (
			<div
				title={sent}
				className="flex gap-3 border-l-2 border-ink bg-surface-2 px-4 py-2.5 text-[15px] leading-relaxed"
			>
				<span aria-hidden="true" className="select-none font-mono text-muted">
					&gt;
				</span>
				<div className="min-w-0 flex-1 whitespace-pre-wrap break-words">
					<span className="sr-only">You: </span>
					{message.content}
					{files.length > 0 && <AttachedFiles files={files} />}
				</div>
			</div>
		);
		if (message.steeredRunId === null) return bubble;
		return (
			<div className="flex flex-col gap-1">
				<span className="font-mono text-xs text-subtle">{steeredNote(message.steeredStep)}</span>
				{bubble}
			</div>
		);
	}
	return (
		<div title={sent}>
			<span className="sr-only">Agent: </span>
			<Markdown text={message.content} />
		</div>
	);
}

function Overlaps({ overlaps }: { overlaps: Awaited<ReturnType<typeof listOverlaps>> }) {
	if (overlaps.length === 0) return null;
	const count = overlaps.length === 1 ? "1 other open chat" : `${overlaps.length} other open chats`;
	return (
		<Disclosure
			className="shrink-0 border-b border-border bg-surface px-3 py-2 md:px-5"
			summaryClass="font-mono text-xs"
			summary={`${count} changed the same files. Merging one may cause conflicts in the others.`}
		>
			<ul className="relative flex max-h-40 flex-col gap-1 overflow-y-auto pt-2 font-mono text-xs">
				{overlaps.map((other) => (
					<li key={other.chatId} className="flex flex-wrap gap-x-2">
						<Link href={`/dashboard/chats/${other.chatId}`} className="underline hover:text-foreground">
							{other.title}
						</Link>
						<span className="break-all text-subtle">{other.files.join(", ")}</span>
					</li>
				))}
			</ul>
		</Disclosure>
	);
}

export default async function ChatPage({
	params,
}: PageProps<"/dashboard/chats/[id]">) {
	const session = await requireSession();
	const { id } = await params;

	if (!z.uuid().safeParse(id).success) notFound();
	const chat = await getChatForUser(db, session.user.id, id);
	if (!chat) notFound();

	const [messages, runs, questions, overlaps, connections, attached, source, projectSkills, notes] = await Promise.all([
		listMessages(db, session.user.id, chat.id),
		listRuns(db, session.user.id, chat.id),
		listRunQuestions(db, session.user.id, chat.id),
		listOverlaps(db, session.user.id, chat.id),
		listConnections(db, session.user.id),
		listAttachments(db, session.user.id, chat.id),
		getModelSource(db, session.user.id),
		listProjectSkills(db, chat.projectId),
		getProjectContext(db, chat.projectId),
	]);
	const activity = await listRunActivity(
		db,
		session.user.id,
		runs.slice(-RUNS_WITH_ACTIVITY).map((run) => run.id),
	);

	const runByMessage = new Map(runs.map((run) => [run.messageId, run] as const));
	const runIds = new Set(runs.map((run) => run.id));
	const stepsByRun = Map.groupBy(activity, (step) => step.runId);
	const questionsByRun = Map.groupBy(questions, (question) => question.runId);
	// The worker marks an expired question a moment later; the page does not wait for it.
	const questionCards = (runId: string) =>
		(questionsByRun.get(runId) ?? []).map((question) => ({
			id: question.id,
			status:
				question.status === "pending" && question.expiresAt.getTime() <= Date.now()
					? ("expired" as const)
					: question.status,
			questions: question.questions,
			answers: question.answers,
			createdAt: question.createdAt.toISOString(),
			expiresAt: question.expiresAt.toISOString(),
		}));
	// Skills the agent offered, shown under its reply with a button to add each.
	const suggestionsByRun = new Map<string, SkillSuggestion[]>();
	for (const step of activity) {
		for (const call of step.calls.filter((c) => c.name === SUGGEST_SKILL)) {
			const result = step.results.find((r) => r.id === call.id);
			const suggestion = result && !result.isError ? readSuggestion(result.preview) : null;
			if (!suggestion) continue;
			const list = suggestionsByRun.get(step.runId) ?? [];
			if (!list.some((s) => s.repo === suggestion.repo && s.path === suggestion.path)) list.push(suggestion);
			suggestionsByRun.set(step.runId, list);
		}
	}
	const addedSkills = projectSkills.map((skill) => skill.name);
	const answersByRun = Map.groupBy(
		messages.filter((message) => message.runId !== null && runIds.has(message.runId)),
		(message) => message.runId,
	);
	// A message the agent read while it worked is shown inside that run.
	const steeredByRun = Map.groupBy(
		messages.filter((message) => message.steeredRunId !== null && runIds.has(message.steeredRunId)),
		(message) => message.steeredRunId,
	);
	const shown = messages.filter(
		(message) =>
			(message.runId === null || !runIds.has(message.runId)) &&
			(message.steeredRunId === null || !runIds.has(message.steeredRunId)),
	);

	const unfinished = runs.filter(
		(run) => run.status === "queued" || run.status === "running",
	);
	const latestResult = runs.reduce<Date | null>(
		(latest, run) =>
			run.finishedAt && (!latest || run.finishedAt > latest) ? run.finishedAt : latest,
		null,
	);
	const ownModels = ownModelOptions(connections);
	const defaultModel = startingModel(
		source,
		paidOwnKeys(ownModels),
		runs.at(-1)?.model,
	);
	const defaultReasoning = runs.at(-1)?.reasoning ?? DEFAULT_REASONING;
	const tests = runs.findLast((run) => run.verification)?.verification;
	const testsPassed = tests && tests.exitCode === 0 && !tests.timedOut;
	// A new step, status or PR can mean new commits on the branch.
	const refreshKey = [
		chat.workingBranch,
		chat.pullRequestNumber,
		chat.merging,
		...runs.map((run) => `${run.status}:${stepsByRun.get(run.id)?.length ?? 0}`),
	].join("|");

	const running = runs.find((run) => run.status === "running");
	const pendingQuestion = running
		? questionCards(running.id).find((question) => question.status === "pending")
		: undefined;
	const canPlay = recordingStore() !== null;
	const chatCost = runs.reduce((sum, run) => sum + run.modelCost + run.sandboxCost + run.webCost, 0);
	const hasPull = chat.pullRequestNumber !== null && chat.pullRequestUrl?.startsWith("https://");

	return (
		// Covers the area beside the sidebar so each column can scroll by itself.
		<div className="flex min-h-[70dvh] flex-col bg-background md:fixed md:inset-y-0 md:right-0 md:left-64 md:min-h-0">
			<AutoRefresh
				active={unfinished.length > 0 || chat.merging}
				intervalMs={unfinished.length > 0 ? undefined : 5000}
			/>
			{chat.unread && latestResult && (
				<MarkSeen chatId={chat.id} until={latestResult.toISOString()} />
			)}

			<header className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-3 md:px-5 md:py-2.5">
				<div className="min-w-0 flex-1">
					<ChatTitle key={chat.title} chatId={chat.id} title={chat.title} />
					<p className="truncate font-mono text-xs text-muted">
						<Link
							href={`/dashboard/projects/${chat.projectId}`}
							className="underline hover:text-foreground"
						>
							{chat.projectName}
						</Link>
						{" · "}
						{chat.baseBranch}
						{chat.workingBranch ? ` → ${chat.workingBranch}` : ""}
						{chat.connected ? "" : " · disconnected"}
						{chat.issueNumber !== null && (
							<>
								{" · "}
								<a
									href={`https://github.com/${chat.projectName}/issues/${chat.issueNumber}`}
									target="_blank"
									rel="noreferrer"
									className="underline hover:text-foreground"
								>
									issue #{chat.issueNumber}
								</a>
							</>
						)}
						{chatCost > 0 && (
							<span title="Estimate from list prices, for runs that recorded a cost">
								{` · about ${formatCost(chatCost)}`}
							</span>
						)}
					</p>
				</div>
				{tests && (
					<span className={`font-mono text-xs ${testsPassed ? "text-green" : "text-red"}`}>
						{testsPassed ? "Tests passed" : "Tests failed"}
					</span>
				)}
				<DeleteChatButton chatId={chat.id} />
			</header>

			{chat.state !== "done" && <Overlaps overlaps={overlaps} />}

			<ChatWorkspace
				thread={
					<ChatThread key={chat.id}>
						<ol className="flex flex-col gap-6">
							{shown.map((message) => {
								const run = runByMessage.get(message.id);
								return (
									<li key={message.id} className="appear flex flex-col gap-4">
										<MessageView message={message} files={attached.filter((file) => file.messageId === message.id)} />
										{run && (
											<RunPanel
												chatId={chat.id}
												canPlay={canPlay}
												run={run}
												steps={stepsByRun.get(run.id) ?? []}
												questions={questionCards(run.id)}
												ahead={unfinished.findIndex((other) => other.id === run.id)}
												steering={run.steer && run.status === "queued" && running !== undefined}
													steered={(steeredByRun.get(run.id) ?? []).map((steered) => ({
														id: steered.id,
														step: steered.steeredStep ?? 0,
														node: (
															<MessageView
																message={steered}
																files={attached.filter((file) => file.messageId === steered.id)}
															/>
														),
													}))}
											/>
										)}
										{run &&
											(answersByRun.get(run.id) ?? []).map((answer) => (
												<MessageView key={answer.id} message={answer} />
											))}
										{run && (
											<SkillSuggestions
												projectId={chat.projectId}
												chatId={chat.id}
												suggestions={suggestionsByRun.get(run.id) ?? []}
												added={addedSkills}
											/>
										)}
									</li>
								);
							})}
						</ol>
					</ChatThread>
				}
				browser={
					<BrowserPanel
						chatId={chat.id}
						canBrowse={chat.startCommand !== null && chat.appPort !== null}
						runActive={running !== undefined}
					/>
				}
				composer={
					chat.merged ? (
						<p className="text-sm text-muted">
							This pull request is merged, so the chat is closed.{" "}
							<Link
								href={`/dashboard/chats/new?project=${chat.projectId}`}
								className="underline hover:text-foreground"
							>
								Start a new chat
							</Link>{" "}
							for further changes.
						</p>
					) : chat.connected ? (
						<>
							{pendingQuestion && (
								<div className="pixel-inset mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 bg-surface px-3 py-2 text-sm">
									<span className="font-mono text-xs uppercase text-accent">Waiting for you</span>
									<a href={`#question-${pendingQuestion.id}`} className="underline hover:text-foreground">
										Answer the agent&apos;s question above
									</a>
								</div>
							)}
							<MessageForm
								key={chat.id}
								chatId={chat.id}
								projectId={chat.projectId}
								branch={chat.workingBranch ?? chat.baseBranch}
								canMerge={hasPull === true}
								defaultModel={defaultModel}
								defaultReasoning={defaultReasoning}
								ownModels={ownModels}
								source={source}
								blocked={pendingQuestion !== undefined}
								running={
									running && { id: running.id, stopping: running.stopRequestedAt !== null }
								}
							/>
						</>
					) : (
						<p className="text-sm text-muted">
							This project is disconnected from GitHub, so the chat is read-only. Reconnect the
							project to keep working.
						</p>
					)
				}
				changes={
					<>
						{hasPull && chat.pullRequestNumber !== null && chat.pullRequestUrl && (
							<PullBar
								done={chat.merged}
								merging={chat.merging}
								mergeNote={chat.mergeNote}
								key={chat.id}
								chatId={chat.id}
								number={chat.pullRequestNumber}
								url={chat.pullRequestUrl}
								model={defaultModel}
								busy={unfinished.length > 0}
								refreshKey={refreshKey}
							/>
						)}
						{!chat.pullRequestUrl && chat.pullRequestError && (
							<p role="alert" className="shrink-0 px-4 pt-3 text-sm text-red">
								Could not open a pull request: {chat.pullRequestError}
							</p>
						)}
						<div className="relative min-h-0 flex-1 md:overflow-y-auto md:overscroll-contain">
							<ChangesPanel
								key={chat.id}
								chatId={chat.id}
								model={defaultModel}
								reasoning={defaultReasoning}
								refreshKey={refreshKey}
							/>
						</div>
					</>
				}
				notes={
					<NotesPanel
						plan={chat.plan}
						planUpdatedAt={chat.planUpdatedAt ? chat.planUpdatedAt.toLocaleString("en") : null}
						projectId={chat.projectId}
						content={notes.content}
						version={notes.version}
						updatedBy={notes.updatedBy}
						updatedAt={notes.updatedAt ? notes.updatedAt.toLocaleString("en") : null}
						maxChars={MAX_CONTEXT_CHARS}
					/>
				}
				files={
					<FileBrowser
						key={chat.id}
						chatId={chat.id}
						projectId={chat.projectId}
						branch={chat.workingBranch}
						refreshKey={refreshKey}
					/>
				}
			/>
		</div>
	);
}
