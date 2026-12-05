import type { FinishedRun, Inbox, PendingQuestion, Preferences } from "@prefill/db";

export type InboxResponse = Inbox & { preferences: Preferences };

/** Runs to announce: finished since the last look, and of a kind the user wants to hear about. */
export function newlyFinished(known: ReadonlySet<string>, inbox: InboxResponse): FinishedRun[] {
	const { notifyRunFinished, notifyRunFailed } = inbox.preferences;
	return inbox.finished.filter(
		(run) =>
			!known.has(run.runId) && (run.status === "failed" ? notifyRunFailed : notifyRunFinished),
	);
}

/** Questions that appeared since the last look. */
export function newlyAsked(known: ReadonlySet<string>, inbox: InboxResponse): PendingQuestion[] {
	return inbox.questions.filter((question) => !known.has(question.id));
}

/** Changes when something the chat lists show has changed. */
export function inboxSignature(inbox: Inbox) {
	return [
		inbox.queued,
		inbox.running,
		inbox.needsAnswer,
		inbox.needsReview,
		inbox.unread,
		inbox.finished[0]?.runId ?? "",
		inbox.questions[0]?.id ?? "",
	].join("|");
}

export const notificationText = (run: FinishedRun) =>
	run.status === "failed" ? "Run failed" : "Run finished";

export const questionText = (question: PendingQuestion) =>
	`The agent has a question · ${question.header}`;
