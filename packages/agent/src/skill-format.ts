// No imports, so browser code can use this file.

export const SUGGEST_SKILL = "suggest_skill";

/** What the chat page needs to offer a suggested skill. */
export type SkillSuggestion = {
	name: string;
	description: string;
	repo: string;
	/** The skill's folder in the repository, "" for its root. */
	path: string;
	ref: string | null;
	files: number;
	why: string;
};

const HEADER = "Skill:";
/** Runs from before skills were added automatically wrote this header. */
const OLD_HEADER = "Suggested skill:";

/** The first line of a suggestion's result, which the chat page turns into a card. */
export function suggestionLine(suggestion: SkillSuggestion) {
	return `${HEADER} ${JSON.stringify(suggestion)}`;
}

/** Reads the first line back. Anything else in the result is ignored. */
export function readSuggestion(output: string): SkillSuggestion | null {
	const first = output.split("\n", 1)[0] ?? "";
	const header = first.startsWith(`${HEADER} `) ? HEADER : first.startsWith(`${OLD_HEADER} `) ? OLD_HEADER : null;
	if (header === null) return null;
	try {
		const value = JSON.parse(first.slice(header.length + 1)) as Record<string, unknown>;
		const text = (key: string) => (typeof value[key] === "string" ? (value[key] as string) : null);
		const name = text("name");
		const repo = text("repo");
		const path = text("path");
		if (!name || !repo || path === null) return null;
		return {
			name,
			description: text("description") ?? "",
			repo,
			path,
			ref: text("ref"),
			files: typeof value.files === "number" ? value.files : 0,
			why: text("why") ?? "",
		};
	} catch {
		return null;
	}
}
