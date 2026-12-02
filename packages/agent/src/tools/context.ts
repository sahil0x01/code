import { tool } from "ai";
import { z } from "zod";
import { ToolError } from "../errors";

/**
 * The sections of the project notes, as the model names them. A subset of `CONTEXT_SECTIONS` in
 * @prefill/db: the plan belongs to one chat, so it is kept with write_plan, not here.
 */
export const CONTEXT_SECTION_NAMES = ["overview", "preferences", "conventions", "status", "done", "questions"] as const;

export type ContextToolsOptions = {
	/** Saves one section of the project's notes. Resolves to a problem to tell the model, or null. */
	update(section: (typeof CONTEXT_SECTION_NAMES)[number], text: string, mode: "replace" | "append"): Promise<string | null>;
	/** Saves this chat's whole plan. Resolves to a problem to tell the model, or null. */
	savePlan(text: string): Promise<string | null>;
	/** Hides secrets in text before it is saved. */
	clean(text: string): string;
};

export const UPDATE_CONTEXT = "update_context";
export const WRITE_PLAN = "write_plan";

/** The model keeps the project's shared notes and this chat's plan up to date. */
export function contextTools({ update, savePlan, clean }: ContextToolsOptions) {
	return {
		[UPDATE_CONTEXT]: tool({
			description:
				"Update the project's shared notes, which every future chat on this project starts from. " +
				"Write only what a newcomer to the project would need and could not quickly read from the code: " +
				"overview (what the project is for and how it is laid out), preferences (what the user has asked for that " +
				"lasts: where and how to deploy, servers and hosts to use (never their passwords or keys), tools, frameworks " +
				"or services to use or avoid, how they want work done, and standing instructions in their own words), " +
				"conventions (how to build, test and write code here, and decisions made), status (what works and what " +
				"changed lately), done (a log of finished work, newest first, one short line each with the date, so a " +
				"newcomer can see what was already built and why) and questions (open issues, risks, things to decide). " +
				"Save a preference the moment the user states it, even in the middle of a run: it is the only way a later " +
				"chat will know. `replace` rewrites the section, so keep what is still true; `append` adds lines to it " +
				"(use it for done). Keep each section short and current. Never put secrets, credentials or long code in it. " +
				"What belongs to this one task goes in write_plan, not here.",
			inputSchema: z.object({
				section: z.enum(CONTEXT_SECTION_NAMES),
				content: z.string().max(6_000).describe("Markdown. Short bullets are best."),
				mode: z.enum(["replace", "append"]).optional().describe("Default replace."),
			}),
			async execute({ section, content, mode }) {
				const problem = await update(section, clean(content), mode ?? "replace");
				if (problem) throw new ToolError(problem);
				return `Saved the ${section} section of the project notes.`;
			},
		}),

		[WRITE_PLAN]: tool({
			description:
				"Write this chat's plan: a markdown document that you and the next runs of this chat read first. " +
				"It replaces the whole plan, so send all of it each time. Keep it to: Goal; What the user asked for " +
				"(their requirements, limits and decisions, in their words); Approach (the design, and why); Steps as a " +
				"checklist with `- [ ]` and `- [x]`, in order; Notes (what you found, files that matter, commands that work, " +
				"what is blocked). Write it before you change anything in work with several steps, tick steps off as " +
				"you finish them, and update it when the user steers or decides something. Never put secrets in it.",
			inputSchema: z.object({
				content: z.string().min(1).max(12_000).describe("The whole plan, as markdown."),
			}),
			async execute({ content }) {
				const problem = await savePlan(clean(content));
				if (problem) throw new ToolError(problem);
				return "Saved the plan for this chat.";
			},
		}),
	};
}
