import { tool } from "ai";
import { z } from "zod";
import { ToolError } from "../errors";

/** The sections of the project notes, as the model names them. Matches `CONTEXT_SECTIONS` in @prefill/db. */
export const CONTEXT_SECTION_NAMES = ["overview", "conventions", "status", "done", "plan", "questions"] as const;

export type ContextToolsOptions = {
	/** Saves one section of the project's notes. Resolves to a problem to tell the model, or null. */
	update(section: (typeof CONTEXT_SECTION_NAMES)[number], text: string, mode: "replace" | "append"): Promise<string | null>;
	/** Hides secrets in text before it is saved. */
	clean(text: string): string;
};

export const UPDATE_CONTEXT = "update_context";

/** The model keeps the project's shared notes up to date, one section at a time. */
export function contextTools({ update, clean }: ContextToolsOptions) {
	return {
		[UPDATE_CONTEXT]: tool({
			description:
				"Update the project's shared notes, which every future chat on this project starts from. " +
				"Write only what a newcomer to the project would need and could not quickly read from the code: " +
				"overview (what the project is for and how it is laid out), conventions (how to build, test and " +
				"write code here, and decisions made), status (what works, what changed lately and where the work " +
				"stands now), done (a log of finished work, newest first, one short line each with the date, so a newcomer can see what was already built and why), plan (what is planned next, in order) and questions (open issues, risks, things to " +
				"decide). `replace` rewrites the section, so keep what is still true; `append` adds lines to it (use it for done). " +
				"Keep each section short and current: remove what is done or no longer true. Never put secrets, " +
				"credentials or long code in it.",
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
	};
}
