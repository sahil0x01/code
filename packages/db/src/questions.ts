import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db } from "./index";
import {
	chat,
	type RunQuestion,
	type RunQuestionAnswer,
	runQuestion,
	type RunQuestionStatus,
	run,
} from "./schema";

export type RunQuestionRow = typeof runQuestion.$inferSelect;

export type CreateRunQuestionInput = {
	runId: string;
	chatId: string;
	userId: string;
	attempt: number;
	toolCallId: string;
	questions: RunQuestion[];
	expiresAt: Date;
};

/** True when every answer matches one of the questions and its offered labels. */
export function answersMatchQuestions(questions: RunQuestion[], answers: RunQuestionAnswer[]) {
	if (answers.length !== questions.length) return false;
	return questions.every((question, index) => {
		const answer = answers[index];
		if (!answer || answer.header !== question.header) return false;
		if (typeof answer.skipped !== "boolean") return false;
		if (answer.custom !== null && (typeof answer.custom !== "string" || answer.custom.length > 2_000)) {
			return false;
		}
		if (!Array.isArray(answer.selected)) return false;
		if (answer.skipped && (answer.selected.length > 0 || answer.custom)) return false;
		if (!answer.skipped && answer.selected.length === 0 && !answer.custom) return false;
		if (!question.multiSelect && answer.selected.length > 1) return false;
		const labels = new Set(question.options.map((option) => option.label));
		return answer.selected.every((label) => labels.has(label));
	});
}

/** Inserts one batch. Retried tool calls find the row they already made. */
export async function createRunQuestion(db: Db, input: CreateRunQuestionInput) {
	const [created] = await db
		.insert(runQuestion)
		.values({
			runId: input.runId,
			chatId: input.chatId,
			userId: input.userId,
			attempt: input.attempt,
			toolCallId: input.toolCallId,
			questions: input.questions,
			expiresAt: input.expiresAt,
		})
		.onConflictDoNothing()
		.returning();

	if (created) return created;

	const [existing] = await db
		.select()
		.from(runQuestion)
		.where(and(eq(runQuestion.runId, input.runId), eq(runQuestion.toolCallId, input.toolCallId)))
		.limit(1);
	if (!existing) throw new Error("The question could not be saved or found again.");
	return existing;
}

export function getRunQuestion(db: Db, id: string) {
	return db
		.select()
		.from(runQuestion)
		.where(eq(runQuestion.id, id))
		.limit(1)
		.then((rows) => rows[0] ?? null);
}

export function getRunQuestionForUser(db: Db, userId: string, id: string) {
	return db
		.select()
		.from(runQuestion)
		.where(and(eq(runQuestion.id, id), eq(runQuestion.userId, userId)))
		.limit(1)
		.then((rows) => rows[0] ?? null);
}

export type AnswerRunQuestionResult =
	| { ok: true; chatId: string; runId: string }
	| { ok: false; reason: "not_found" | "not_pending" | "expired" | "run_not_running" | "invalid" };

/**
 * Compare-and-set: only a pending question on the current running attempt can be answered.
 * Locks the chat and run first, matching the order every other run write uses.
 */
export function answerRunQuestion(
	db: Db,
	userId: string,
	id: string,
	answers: RunQuestionAnswer[],
): Promise<AnswerRunQuestionResult> {
	return db.transaction(async (tx): Promise<AnswerRunQuestionResult> => {
		const [found] = await tx
			.select({ chatId: runQuestion.chatId, runId: runQuestion.runId })
			.from(runQuestion)
			.where(and(eq(runQuestion.id, id), eq(runQuestion.userId, userId)))
			.limit(1);
		if (!found) return { ok: false, reason: "not_found" };

		await tx.select({ id: chat.id }).from(chat).where(eq(chat.id, found.chatId)).for("update");
		const [currentRun] = await tx
			.select({ status: run.status, attempts: run.attempts })
			.from(run)
			.where(eq(run.id, found.runId))
			.for("update");
		const [current] = await tx
			.select()
			.from(runQuestion)
			.where(eq(runQuestion.id, id))
			.for("update");
		if (!current) return { ok: false, reason: "not_found" };
		if (current.status !== "pending") return { ok: false, reason: "not_pending" };
		if (current.expiresAt.getTime() <= Date.now()) {
			await tx
				.update(runQuestion)
				.set({ status: "expired" })
				.where(and(eq(runQuestion.id, id), eq(runQuestion.status, "pending")));
			return { ok: false, reason: "expired" };
		}
		if (!currentRun || currentRun.status !== "running" || currentRun.attempts !== current.attempt) {
			return { ok: false, reason: "run_not_running" };
		}
		if (!answersMatchQuestions(current.questions, answers)) {
			return { ok: false, reason: "invalid" };
		}

		await tx
			.update(runQuestion)
			.set({ status: "answered", answers, answeredAt: new Date() })
			.where(and(eq(runQuestion.id, id), eq(runQuestion.status, "pending")));
		return { ok: true, chatId: current.chatId, runId: current.runId };
	});
}

/** Marks one attempt's pending questions as expired. Answered rows are left alone. */
export async function expireRunQuestion(db: Db, id: string, attempt: number) {
	const rows = await db
		.update(runQuestion)
		.set({ status: "expired" })
		.where(
			and(
				eq(runQuestion.id, id),
				eq(runQuestion.attempt, attempt),
				eq(runQuestion.status, "pending"),
			),
		)
		.returning({ id: runQuestion.id });
	return rows.length === 1;
}

/** The tool is leaving without an answer: a Stop, a crash, or an abort. */
export async function cancelRunQuestion(db: Db, id: string, attempt: number) {
	await db
		.update(runQuestion)
		.set({ status: "cancelled" })
		.where(
			and(
				eq(runQuestion.id, id),
				eq(runQuestion.attempt, attempt),
				eq(runQuestion.status, "pending"),
			),
		);
}

/** A run ended or a newer attempt started: no card may stay answerable. */
export async function cancelPendingRunQuestions(
	db: Db,
	runId: string,
	status: Extract<RunQuestionStatus, "cancelled" | "expired"> = "cancelled",
) {
	await db
		.update(runQuestion)
		.set({ status })
		.where(and(eq(runQuestion.runId, runId), eq(runQuestion.status, "pending")));
}

export async function countRunQuestions(db: Db, runId: string) {
	const [row] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(runQuestion)
		.where(eq(runQuestion.runId, runId));
	return row?.count ?? 0;
}

/** Every question in a chat, oldest first, for the chat page and its history. */
export function listRunQuestions(db: Db, userId: string, chatId: string) {
	return db
		.select()
		.from(runQuestion)
		.where(and(eq(runQuestion.userId, userId), eq(runQuestion.chatId, chatId)))
		.orderBy(asc(runQuestion.createdAt));
}

export function getPendingQuestionForChat(db: Db, userId: string, chatId: string) {
	return db
		.select({ id: runQuestion.id })
		.from(runQuestion)
		.innerJoin(run, eq(run.id, runQuestion.runId))
		.where(
			and(
				eq(runQuestion.userId, userId),
				eq(runQuestion.chatId, chatId),
				eq(runQuestion.status, "pending"),
				eq(run.status, "running"),
				gt(runQuestion.expiresAt, new Date()),
			),
		)
		.limit(1)
		.then((rows) => rows[0] ?? null);
}

export function getPendingRunQuestion(db: Db, userId: string, runId: string) {
	return db
		.select()
		.from(runQuestion)
		.where(
			and(
				eq(runQuestion.userId, userId),
				eq(runQuestion.runId, runId),
				eq(runQuestion.status, "pending"),
				gt(runQuestion.expiresAt, new Date()),
			),
		)
		.limit(1)
		.then((rows) => rows[0] ?? null);
}

export type PendingRunQuestion = {
	id: string;
	chatId: string;
	title: string;
	runId: string;
	header: string;
	createdAt: Date;
	expiresAt: Date;
};

/** Questions waiting for this user, for the inbox toast and count. */
export function listPendingRunQuestions(db: Db, userId: string): Promise<PendingRunQuestion[]> {
	return db
		.select({
			id: runQuestion.id,
			chatId: runQuestion.chatId,
			title: chat.title,
			runId: runQuestion.runId,
			header: sql<string>`coalesce(${runQuestion.questions}->0->>'header', 'Question')`,
			createdAt: runQuestion.createdAt,
			expiresAt: runQuestion.expiresAt,
		})
		.from(runQuestion)
		.innerJoin(run, eq(run.id, runQuestion.runId))
		.innerJoin(chat, eq(chat.id, runQuestion.chatId))
		.where(
			and(
				eq(runQuestion.userId, userId),
				eq(runQuestion.status, "pending"),
				eq(run.status, "running"),
				gt(runQuestion.expiresAt, new Date()),
			),
		)
		.orderBy(asc(runQuestion.createdAt));
}

/** Answered decisions from earlier runs, for the agent's memory of the chat. */
export function listAnsweredRunQuestions(db: Db, runIds: string[]) {
	if (runIds.length === 0) return Promise.resolve([]);
	return db
		.select({
			runId: runQuestion.runId,
			questions: runQuestion.questions,
			answers: runQuestion.answers,
		})
		.from(runQuestion)
		.where(and(inArray(runQuestion.runId, runIds), eq(runQuestion.status, "answered")))
		.orderBy(asc(runQuestion.createdAt));
}
