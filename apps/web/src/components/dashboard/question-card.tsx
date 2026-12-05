"use client";

import { useActionState, useEffect, useState } from "react";
import { answerQuestion, type QuestionState } from "@/actions/questions";
import { buttonClass } from "@/components/ui/styles";
import type { RunQuestion, RunQuestionAnswer } from "@prefill/db";

export type QuestionCardData = {
	id: string;
	status: "pending" | "answered" | "expired" | "cancelled";
	questions: RunQuestion[];
	answers: RunQuestionAnswer[] | null;
	createdAt: string;
	expiresAt: string;
};

type Choice = { selected: string[]; custom: string; skipped: boolean };

const initialState: QuestionState = { status: "idle" };

function countdown(until: string) {
	const ms = Math.max(0, new Date(until).getTime() - Date.now());
	const seconds = Math.ceil(ms / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Starts as null so the server and client agree, then ticks once mounted. */
function useCountdown(until: string) {
	const [left, setLeft] = useState<string | null>(null);
	useEffect(() => {
		const tick = () => setLeft(countdown(until));
		tick();
		const timer = setInterval(tick, 1000);
		return () => clearInterval(timer);
	}, [until]);
	return left;
}

function chosenText(question: RunQuestion, answer: RunQuestionAnswer | undefined) {
	if (!answer || answer.skipped) return "Skipped — the agent used its judgment.";
	const labels = answer.selected.map((label) => {
		const option = question.options.find((candidate) => candidate.label === label);
		return option?.description ? `${label} — ${option.description}` : label;
	});
	if (answer.custom) labels.push(`Your answer: ${answer.custom}`);
	return labels.join(" · ");
}

function AnswerSummary({ question, answers }: { question: QuestionCardData; answers: RunQuestionAnswer[] | null }) {
	return (
		<details className="border border-border bg-surface px-3 py-2">
			<summary className="cursor-pointer font-mono text-xs text-muted">
				You answered the agent&apos;s questions
			</summary>
			<ul className="mt-2 flex flex-col gap-2 text-sm">
				{question.questions.map((item, index) => (
					<li key={`${item.header}-${index}`}>
						<span className="font-mono text-xs uppercase text-subtle">{item.header}</span>
						<p className="text-muted">{chosenText(item, answers?.[index])}</p>
					</li>
				))}
			</ul>
		</details>
	);
}

export function QuestionCard({
	question,
	runActive,
}: {
	question: QuestionCardData;
	runActive: boolean;
}) {
	const [state, formAction, pending] = useActionState(answerQuestion, initialState);
	const [choices, setChoices] = useState<Choice[]>(() =>
		question.questions.map((item, index) => {
			const answer = question.answers?.[index];
			return {
				selected: answer?.selected ?? [],
				custom: answer?.custom ?? "",
				skipped: answer?.skipped ?? false,
			};
		}),
	);
	const left = useCountdown(question.expiresAt);
	const timeUp = left === "0:00";
	const sealed = pending || timeUp || state.status === "success";

	if (question.status === "answered") {
		return <AnswerSummary question={question} answers={question.answers} />;
	}
	if (question.status !== "pending" || !runActive) {
		return (
			<p className="border border-border bg-surface px-3 py-2 text-sm text-muted">
				{question.status === "cancelled" || !runActive
					? "The run ended before you answered. Send your answer as a message to continue."
					: "The time to answer ran out. The run stopped and its work was saved. Send your answer as a message to continue."}
			</p>
		);
	}

	const update = (index: number, next: Partial<Choice>) =>
		setChoices((old) => old.map((choice, at) => (at === index ? { ...choice, ...next } : choice)));
	const complete = choices.every(
		(choice) => choice.skipped || choice.selected.length > 0 || choice.custom.trim() !== "",
	);
	const answers = question.questions.map((item, index) => ({
		header: item.header,
		selected: choices[index]?.selected ?? [],
		custom: choices[index]?.custom.trim() || null,
		skipped: choices[index]?.skipped ?? false,
	}));

	return (
		<section
			id={`question-${question.id}`}
			aria-label="The agent's question"
			className="appear border-l-4 border-accent bg-surface p-4"
		>
			<header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<h3 className="font-mono text-xs uppercase text-accent">The agent needs a decision</h3>
				<span className="font-mono text-xs text-muted">
					{left === null ? "Waiting for you" : left === "0:00" ? "Time is up" : `${left} left`}
				</span>
			</header>

			<form action={formAction} className="mt-3 flex flex-col gap-4">
				<input type="hidden" name="questionId" value={question.id} />
				<input type="hidden" name="answers" value={JSON.stringify(answers)} />

				{question.questions.map((item, index) => {
					const choice = choices[index] ?? { selected: [], custom: "", skipped: false };
					const group = `question-${question.id}-${index}`;
					return (
						<fieldset key={group} className="flex flex-col gap-2">
							<legend className="font-mono text-xs uppercase text-subtle">{item.header}</legend>
							<p className="text-[15px] font-medium leading-relaxed">{item.question}</p>

							<div className="flex flex-col gap-1.5">
								{item.options.map((option) => {
									const checked = choice.selected.includes(option.label);
									return (
										<label
											key={option.label}
											className={`flex cursor-pointer items-start gap-2.5 border px-3 py-2 transition-colors ${
												checked ? "border-ink bg-surface-2" : "border-border hover:bg-surface-2"
											}`}
										>
											<input
												type={item.multiSelect ? "checkbox" : "radio"}
												name={group}
												value={option.label}
												disabled={sealed || choice.skipped}
												checked={checked}
												onChange={() =>
													update(index, {
														skipped: false,
														selected: item.multiSelect
															? checked
																? choice.selected.filter((label) => label !== option.label)
																: [...choice.selected, option.label]
															: [option.label],
														custom: item.multiSelect ? choice.custom : "",
													})
												}
												className="mt-1 size-4 accent-[var(--accent)]"
											/>
											<span className="flex min-w-0 flex-col gap-0.5">
												<span className="flex flex-wrap items-center gap-2 text-sm font-medium">
													{option.label}
													{option.recommended && (
														<span className="border border-accent px-1 font-mono text-[10px] uppercase text-accent">
															Recommended
														</span>
													)}
												</span>
												{option.description && (
													<span className="text-sm text-muted">{option.description}</span>
												)}
											</span>
										</label>
									);
								})}

								<label className="flex flex-col gap-1.5 border border-border px-3 py-2">
									<span className="font-mono text-xs text-muted">Or type your own answer</span>
									<input
										type="text"
										value={choice.custom}
										disabled={sealed || choice.skipped}
										maxLength={2_000}
										onChange={(event) =>
											update(index, {
												skipped: false,
												custom: event.target.value,
												selected: item.multiSelect ? choice.selected : [],
											})
										}
										placeholder="Something else…"
										className="field"
									/>
								</label>
							</div>

							<button
								type="button"
								disabled={sealed}
								onClick={() =>
									update(index, {
										skipped: !choice.skipped,
										selected: [],
										custom: "",
									})
								}
								className="w-fit font-mono text-xs text-muted underline hover:text-foreground disabled:cursor-not-allowed disabled:text-subtle"
							>
								{choice.skipped ? "Answer this instead" : "Skip this question — let the agent decide"}
							</button>
						</fieldset>
					);
				})}

				<div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
					<button type="submit" disabled={sealed || !complete} className={buttonClass()}>
						{pending ? "Sending…" : "Send answer"}
					</button>
					<p className="text-xs text-muted">
						{timeUp
							? "Time is up. The run is stopping; send your answer as a message to continue."
							: "The run is paused while it waits. Don't paste passwords, API keys, or other secrets."}
					</p>
				</div>

				{state.status === "error" && (
					<p role="alert" className="text-sm text-red">
						{state.message}
					</p>
				)}
				{state.status === "success" && (
					<p role="status" className="text-sm text-green">
						Sent. The agent is continuing.
					</p>
				)}
			</form>
		</section>
	);
}
