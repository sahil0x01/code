/**
 * Models often copy code with the wrong indentation, trailing spaces or typographic quotes.
 * When an exact match fails, these looser matches find the one place they meant, so the edit
 * works instead of costing a round trip. A match is only used when it is unambiguous.
 */

export type Located = { start: number; end: number; how: string };

const QUOTES: [RegExp, string][] = [
	[/[‘’]/g, "'"],
	[/[“”]/g, '"'],
	[/[–—]/g, "-"],
	[/ /g, " "],
];

const plain = (value: string) => QUOTES.reduce((text, [pattern, to]) => text.replace(pattern, to), value);

/** Where each line starts in the text. */
function lineStarts(text: string) {
	const starts = [0];
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
	return starts;
}

/**
 * Runs of whole lines of `text` that equal the lines of `wanted` once `normalise` is applied
 * to both. Returns the character range of each run.
 */
function lineRuns(text: string, wanted: string, normalise: (line: string) => string): Located[] {
	const lines = text.split("\n");
	const want = wanted.replace(/\n+$/, "").split("\n").map(normalise);
	if (want.length === 0 || want.every((line) => line === "")) return [];
	const starts = lineStarts(text);
	const found: Located[] = [];
	for (let first = 0; first + want.length <= lines.length; first++) {
		let same = true;
		for (let offset = 0; offset < want.length; offset++) {
			if (normalise(lines[first + offset] ?? "") !== want[offset]) {
				same = false;
				break;
			}
		}
		if (!same) continue;
		const last = first + want.length - 1;
		found.push({ start: starts[first] ?? 0, end: (starts[last] ?? 0) + (lines[last] ?? "").length, how: "" });
	}
	return found;
}

/** The single place `oldString` was meant, found by trying looser matches in turn. */
export function locateLoosely(text: string, oldString: string): Located | undefined {
	const strategies: [string, (line: string) => string][] = [
		["ignoring trailing whitespace", (line) => line.trimEnd()],
		["ignoring indentation", (line) => line.trim()],
		["ignoring indentation and typographic quotes", (line) => plain(line.trim())],
	];
	for (const [how, normalise] of strategies) {
		const runs = lineRuns(text, oldString, normalise);
		if (runs.length === 1 && runs[0]) return { ...runs[0], how };
		// Several matches are ambiguous: leave it to the model to add context.
		if (runs.length > 1) return undefined;
	}
	return undefined;
}

const indentOf = (line: string) => /^[ \t]*/.exec(line)?.[0] ?? "";

/**
 * `newString` moved to the indentation the file uses. Each indentation the model used in
 * `oldString` is paired with the one on the matching line of the file, so a model that wrote
 * spaces for a file with tabs gets tabs at every level. Other indentation shifts by the
 * difference at the first line.
 */
export function reindent(fileSpan: string, oldString: string, newString: string) {
	const fileLines = fileSpan.split("\n");
	const oldLines = oldString.replace(/\n+$/, "").split("\n");
	const pairs = new Map<string, string>();
	for (const [index, line] of oldLines.entries()) {
		const there = fileLines[index];
		if (line.trim() === "" || there === undefined) continue;
		if (!pairs.has(indentOf(line))) pairs.set(indentOf(line), indentOf(there));
	}
	const have = indentOf(oldLines.find((line) => line.trim() !== "") ?? "");
	const want = indentOf(fileLines.find((line) => line.trim() !== "") ?? "");
	if (have === want && [...pairs].every(([from, to]) => from === to)) return newString;
	return newString
		.split("\n")
		.map((line) => {
			if (line.trim() === "") return line;
			const mine = indentOf(line);
			const mapped = pairs.get(mine);
			if (mapped !== undefined) return mapped + line.slice(mine.length);
			if (line.startsWith(have)) return want + line.slice(have.length);
			return line;
		})
		.join("\n");
}

const HINT_CONTEXT = 2;
const HINT_LINES = 12;

/** The lines of the file nearest to what the model asked for, to help it copy them exactly. */
export function nearestLines(text: string, oldString: string) {
	const wanted = oldString.split("\n").map((line) => plain(line.trim())).filter(Boolean);
	if (wanted.length === 0) return "";
	const lines = text.split("\n");
	const words = (line: string) => new Set(line.match(/\w+/g) ?? []);
	const wantedWords = wanted.map(words);
	// The file line sharing the most words with any wanted line.
	let at = -1;
	let best = 0;
	for (const [index, line] of lines.entries()) {
		const have = words(plain(line));
		for (const want of wantedWords) {
			const shared = [...want].filter((word) => have.has(word)).length;
			const score = shared / Math.max(want.size, have.size, 1);
			if (shared >= 2 && score > best) {
				best = score;
				at = index;
			}
		}
	}
	if (at === -1 || best < 0.4) return "";
	const from = Math.max(0, at - HINT_CONTEXT);
	const to = Math.min(lines.length, from + HINT_LINES);
	return lines
		.slice(from, to)
		.map((line, index) => `${String(from + index + 1).padStart(6)}\t${line}`)
		.join("\n");
}
