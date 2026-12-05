import { type AskUser, type AskUserAnswer, type AskUserQuestion, ToolError } from "@prefill/agent";
import {
	cancelRunQuestion,
	countRunQuestions,
	createRunQuestion,
	type Db,
	expireRunQuestion,
	getRunQuestion,
} from "@prefill/db";

export const DEFAULT_QUESTION_TIMEOUT_MS = 15 * 60_000;
export const DEFAULT_QUESTION_POLL_MS = 1_000;
export const DEFAULT_MAX_QUESTIONS_PER_RUN = 5;

export class QuestionTimeoutError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "QuestionTimeoutError";
	}
}

type AskUserOptions = {
	db: Db;
	runId: string;
	chatId: string;
	userId: string;
	attempt: number;
	/** Added to every job, so a stop is noticed while the tool waits. */
	signal: AbortSignal;
	/** Removes project secrets from the question text the user sees. */
	clean(text: string): string;
	timeoutMs?: number;
	pollMs?: number;
	maxPerRun?: number;
	/** Ends the run when nobody answers in time, with the message to report. */
	onTimeout(message: string): void;
};

function aborted() {
	const error = new Error("The run was stopped.");
	error.name = "AbortError";
	return error;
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

function cleanQuestions(questions: AskUserQuestion[], clean: (text: string) => string) {
	return questions.map((question) => ({
		...question,
		header: clean(question.header),
		question: clean(question.question),
		options: question.options.map((option) => ({
			...option,
			label: clean(option.label),
			...(option.description === undefined ? {} : { description: clean(option.description) }),
		})),
	}));
}

/**
 * The runner's side of ask_user: one database row per batch, polled until the user
 * answers. Nothing is kept in memory that a retry could not rebuild.
 */
export function createAskUser(options: AskUserOptions): AskUser {
	const timeoutMs = options.timeoutMs ?? DEFAULT_QUESTION_TIMEOUT_MS;
	const pollMs = options.pollMs ?? DEFAULT_QUESTION_POLL_MS;
	const maxPerRun = options.maxPerRun ?? DEFAULT_MAX_QUESTIONS_PER_RUN;
	let asked = 0;

	return async ({ questions, toolCallId, signal }) => {
		if (asked >= maxPerRun) {
			throw new ToolError(
				`You have already asked the user ${asked} times in this run. Decide with your best judgment and say what you chose.`,
			);
		}
		asked++;
		if ((await countRunQuestions(options.db, options.runId)) >= maxPerRun) {
			throw new ToolError(
				"You have asked the user enough in this run. Decide with your best judgment and say what you chose.",
			);
		}

		const clean = cleanQuestions(questions, options.clean);
		const expiresAt = new Date(Date.now() + timeoutMs);
		const row = await createRunQuestion(options.db, {
			runId: options.runId,
			chatId: options.chatId,
			userId: options.userId,
			attempt: options.attempt,
			toolCallId,
			questions: clean,
			expiresAt,
		});
		// A retried tool call finds its own answer.
		if (row.status === "answered" && row.answers) return row.answers;
		if (row.status !== "pending") {
			throw new QuestionTimeoutError("Stopped: the question is no longer waiting for an answer.");
		}

		const combined = signal
			? AbortSignal.any([options.signal, signal])
			: options.signal;
		const minutes = Math.round(timeoutMs / 60_000);

		try {
			while (true) {
				if (combined.aborted) throw aborted();
				const current = await getRunQuestion(options.db, row.id);
				if (!current) {
					throw new QuestionTimeoutError("Stopped: the question was removed.");
				}
				if (current.status === "answered" && current.answers) {
					return current.answers as AskUserAnswer[];
				}
				if (current.status === "expired" || current.status === "cancelled") {
					throw new QuestionTimeoutError(
						"Stopped: the question is no longer waiting for an answer. Send your answer as a message to continue.",
					);
				}
				if (current.expiresAt.getTime() <= Date.now()) {
					// A last look, so an answer that lands on the boundary is not lost.
					const final = await getRunQuestion(options.db, row.id);
					if (final?.status === "answered" && final.answers) {
						return final.answers as AskUserAnswer[];
					}
					await expireRunQuestion(options.db, row.id, options.attempt);
					const message = `Stopped: no answer to the agent's question within ${minutes} minutes. The work is saved; send your answer as a message to continue.`;
					options.onTimeout(message);
					throw new QuestionTimeoutError(message);
				}
				await sleep(pollMs, combined);
			}
		} finally {
			// Leaves an answered or expired row alone; only a pending one is cancelled.
			await cancelRunQuestion(options.db, row.id, options.attempt).catch(() => {});
		}
	};
}
