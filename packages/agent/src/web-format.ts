// No imports, so browser code can use this file.

export const WEB_TOOLS = ["web_search", "fetch_url"] as const;

export type WebSource = { url: string; title: string };

const HEADER = "Sources:";

/** The list a web tool's result starts with, which the chat page shows as links. */
export function sourceList(sources: WebSource[]) {
	const lines = sources.map((source, index) => {
		const title = source.title.replace(/\s+/g, " ").trim().slice(0, 150);
		return `${index + 1}. ${source.url}${title ? ` | ${title}` : ""}`;
	});
	return [HEADER, ...lines].join("\n");
}

/** Reads the list back. Only the lines at the very start count, so page text cannot add to it. */
export function webSources(output: string): WebSource[] {
	const lines = output.split("\n");
	if (lines[0] !== HEADER) return [];
	const found: WebSource[] = [];
	for (const line of lines.slice(1)) {
		const match = /^\d+\. (https?:\/\/\S+)(?: \| (.*))?$/.exec(line);
		if (!match) break;
		found.push({ url: match[1] ?? "", title: match[2] ?? "" });
	}
	return found;
}
