"use server";

import {
	answerRunQuestion,
	answersMatchQuestions,
	getRunQuestionForUser,
	type RunQuestionAnswer,
} from "@prefill/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { requireSession } from "@/server/session";

export type QuestionState =
	| { status: "idle" }
	| { status: "success" }
	| { status: "error"; message: string };

const answer = z.object({
	header: z.string().max(24),
	selected: z.array(z.string().max(80)).max(4),
	custom: z.string().max(2_000).nullable(),
	skipped: z.boolean(),
});

const input = z.object({
	questionId: z.uuid(),
	answers: z.array(answer).min(1).max(4),
});

const failures = {
	not_found: "That question no longer exists.",
	not_pending: "The question has already been answered.",
	expired: "The time to answer ran out. Send your answer as a message to continue.",
	run_not_running: "The run has already moved on. Send your answer as a message to continue.",
	invalid: "Choose one of the options for every question, or skip it.",
} as const;

export async function answerQuestion(
	_previous: QuestionState,
	formData: FormData,
): Promise<QuestionState> {
	const { user } = await requireSession();

	let answers: unknown;
	try {
		answers = JSON.parse(String(formData.get("answers") ?? "[]"));
	} catch {
		return { status: "error", message: "The answer could not be read. Try again." };
	}
	const parsed = input.safeParse({
		questionId: formData.get("questionId"),
		answers,
	});
	if (!parsed.success) {
		return { status: "error", message: "Answer each question or skip it, then send again." };
	}

	const question = await getRunQuestionForUser(db, user.id, parsed.data.questionId);
	if (!question) return { status: "error", message: failures.not_found };
	if (question.status !== "pending") {
		return { status: "error", message: failures.not_pending };
	}
	if (!answersMatchQuestions(question.questions, parsed.data.answers as RunQuestionAnswer[])) {
		return { status: "error", message: failures.invalid };
	}

	const result = await answerRunQuestion(
		db,
		user.id,
		question.id,
		parsed.data.answers as RunQuestionAnswer[],
	);
	if (!result.ok) return { status: "error", message: failures[result.reason] };

	revalidatePath(`/dashboard/chats/${result.chatId}`);
	revalidatePath("/dashboard", "layout");
	return { status: "success" };
}
