import { tool } from "ai";
import { z } from "zod";

export const askUserQuestionSchema = z
	.object({
		header: z
			.string()
			.min(1)
			.max(24)
			.describe("A short label for the decision, such as Auth, Scope or Copy."),
		question: z.string().min(1).max(600).describe("The question, in one or two sentences."),
		options: z
			.array(
				z.object({
					label: z.string().min(1).max(80).describe("What the user picks."),
					description: z
						.string()
						.max(200)
						.optional()
						.describe("One sentence on what this choice means."),
					recommended: z
						.boolean()
						.optional()
						.describe("Mark the option you recommend, if you have a view."),
				}),
			)
			.min(2)
			.max(4)
			.describe("Two to four concrete choices. The UI adds its own Other and Skip choices."),
		multiSelect: z
			.boolean()
			.optional()
			.describe("True when the user may pick more than one option."),
	})
	.superRefine((question, check) => {
		const labels = new Set<string>();
		for (const option of question.options) {
			if (labels.has(option.label)) {
				check.addIssue({ code: "custom", message: `Option labels must be unique ("${option.label}").` });
			}
			labels.add(option.label);
		}
		if (question.options.filter((option) => option.recommended).length > 1) {
			check.addIssue({ code: "custom", message: "Mark at most one option as recommended." });
		}
	});

export const askUserInputSchema = z.object({
	questions: z
		.array(askUserQuestionSchema)
		.min(1)
		.max(4)
		.describe("Ask all independent questions in one call. Split dependent questions across calls."),
});

export type AskUserQuestion = z.infer<typeof askUserQuestionSchema>;
export type AskUserAnswer = {
	header: string;
	selected: string[];
	custom: string | null;
	skipped: boolean;
};
export type AskUser = (input: {
	questions: AskUserQuestion[];
	toolCallId: string;
	signal?: AbortSignal;
}) => Promise<AskUserAnswer[]>;

export const ASK_USER_DESCRIPTION = `Ask the user to decide something you cannot safely decide or verify yourself. Use it only when the answer changes the work: scope, behavior that could reasonably go either way, data loss, spending money, a public interface, or a credential you genuinely need. Do not use it to ask permission for steps the task obviously needs, to confirm a plan, or for facts you can read in the repository. Ask all independent questions in one call (at most four), each with two to four concrete options. Put the option you recommend first and mark it recommended; explain briefly in its description. The user can pick an option, type their own answer, or skip. The run pauses until they answer (up to 15 minutes), so ask only once unless the answer raises a genuinely new decision.`;

export const ASK_USER_INSTRUCTIONS = `# Asking the user

You can ask the user to decide something with the ask_user tool. A human is watching the chat, but every question stops the work and keeps a sandbox running, so treat asking as expensive.

Use it only when a decision is genuinely the user's and you cannot safely choose a default: what the product should do when both readings are reasonable, a change that could lose data or spend money, a public interface, or a credential you truly need. Do not ask for permission for steps the task obviously needs, for facts you can find in the repository, or for style choices with a sensible default. Read the code first.

Ask all independent questions in one call, with two to four concrete options. Put the option you recommend first and mark it recommended. The user can also type their own answer or skip. If they skip, use your judgment and say what you chose. Never ask for passwords, API keys, tokens, or other secrets.

While the tool waits, the run is paused and the sandbox stays alive. If the user does not answer within 15 minutes, the run stops and saves its work.`;

function describeAnswer(question: AskUserQuestion, answer: AskUserAnswer | undefined) {
	if (!answer || answer.skipped) {
		return `${question.header}: skipped — use your judgment and say what you chose.`;
	}
	const chosen = answer.selected.map((label) => {
		const option = question.options.find((candidate) => candidate.label === label);
		return option?.description ? `"${label}" (${option.description})` : `"${label}"`;
	});
	if (answer.custom) chosen.push(`Their own answer: "${answer.custom}"`);
	return `${question.header}: ${chosen.join("; ")}`;
}

/** The tool result the model reads: the chosen labels, their descriptions, and custom text. */
export function formatAnswers(questions: AskUserQuestion[], answers: AskUserAnswer[]) {
	return [
		"<answers>",
		"The user answered your questions.",
		...questions.map((question, index) => `${index + 1}. ${describeAnswer(question, answers[index])}`),
		"</answers>",
	].join("\n");
}

export function askUserTool(ask: AskUser) {
	return tool({
		description: ASK_USER_DESCRIPTION,
		inputSchema: askUserInputSchema,
		async execute({ questions }, { toolCallId, abortSignal }) {
			const answers = await ask({ questions, toolCallId, signal: abortSignal });
			return formatAnswers(questions, answers);
		},
	});
}
