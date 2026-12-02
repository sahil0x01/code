/** The project notes are one markdown document with these sections, in this order. */
export const CONTEXT_SECTIONS = {
	overview: "Overview",
	preferences: "Preferences",
	conventions: "Conventions",
	status: "Current status",
	done: "Done",
	plan: "Plan",
	questions: "Open questions",
} as const;

export type ContextSection = keyof typeof CONTEXT_SECTIONS;

/** What the document can hold. Every run reads it, so it is kept short. */
export const MAX_CONTEXT_CHARS = 16_000;

const order = Object.values(CONTEXT_SECTIONS);
const heading = /^##[ \t]+(.+?)[ \t]*$/;

/** The document split at its `## ` headings. Text before the first heading is kept as `intro`. */
function parse(markdown: string) {
	const sections = new Map<string, string>();
	let intro = "";
	let current: string | undefined;
	const body: string[] = [];
	const flush = () => {
		const text = body.join("\n").trim();
		if (current === undefined) intro = text;
		else sections.set(current, [sections.get(current), text].filter(Boolean).join("\n\n"));
		body.length = 0;
	};
	for (const line of markdown.split("\n")) {
		const match = heading.exec(line);
		if (match?.[1]) {
			flush();
			current = match[1];
		} else {
			body.push(line);
		}
	}
	flush();
	return { intro, sections };
}

function build(intro: string, sections: Map<string, string>) {
	const known = order.filter((name) => sections.has(name));
	// Sections the user added themselves stay, after the known ones, in the order they came.
	const extra = [...sections.keys()].filter((name) => !order.includes(name as (typeof order)[number]));
	const parts = [intro, ...[...known, ...extra].map((name) => `## ${name}\n\n${sections.get(name) ?? ""}`.trimEnd())];
	return `${parts.filter(Boolean).join("\n\n")}\n`.replace(/^\n+$/, "");
}

/** One section's text, or "" when the document has none. */
export function readSection(markdown: string, section: ContextSection) {
	return parse(markdown).sections.get(CONTEXT_SECTIONS[section]) ?? "";
}

/**
 * The document with one section replaced (or added to the end of it). The other sections are
 * kept as they are, so two chats updating different sections do not undo each other.
 */
export function writeSection(markdown: string, section: ContextSection, text: string, mode: "replace" | "append" = "replace") {
	const { intro, sections } = parse(markdown);
	const name = CONTEXT_SECTIONS[section];
	const next = mode === "append" ? [sections.get(name), text.trim()].filter(Boolean).join("\n") : text.trim();
	if (next === "") sections.delete(name);
	else sections.set(name, next);
	return build(intro, sections);
}
