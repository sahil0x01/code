import type { Sandbox } from "@prefill/sandbox";

const MAX_CHARS = 4_000;
const MAX_TREE_LINES = 80;

// One command, so it costs one round trip. Every part is allowed to be empty.
const SCRIPT = `
echo "##tree"
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git ls-files --cached --others --exclude-standard 2>/dev/null | awk -F/ '{ if (NF==1) print $1; else print $1"/"$2 (NF>2 ? "/" : "") }' | sort -u | head -n 400
else
  find . -mindepth 1 -maxdepth 2 \\( -name .git -o -name node_modules \\) -prune -o -print | sed 's|^\\./||' | sort | head -n 400
fi
echo "##files"
git ls-files 2>/dev/null | wc -l
echo "##manager"
for f in pnpm-lock.yaml yarn.lock bun.lockb bun.lock package-lock.json uv.lock poetry.lock Pipfile.lock requirements.txt Cargo.lock go.sum Gemfile.lock composer.lock pom.xml build.gradle build.gradle.kts Makefile; do [ -e "$f" ] && echo "$f"; done
echo "##scripts"
[ -f package.json ] && node -e 'const s=require("./package.json").scripts||{};for(const k of Object.keys(s).slice(0,25))console.log(k+": "+String(s[k]).slice(0,100))' 2>/dev/null
echo "##git"
git status --short 2>/dev/null | head -n 15
git log --oneline -n 5 2>/dev/null
echo "##tools"
for t in node python3 go cargo ruby java docker rg; do command -v $t >/dev/null 2>&1 && echo $t; done
`;

const MANAGERS: Record<string, string> = {
	"pnpm-lock.yaml": "pnpm",
	"yarn.lock": "yarn",
	"bun.lockb": "bun",
	"bun.lock": "bun",
	"package-lock.json": "npm",
	"uv.lock": "uv (Python)",
	"poetry.lock": "poetry (Python)",
	"Pipfile.lock": "pipenv (Python)",
	"requirements.txt": "pip (Python)",
	"Cargo.lock": "cargo (Rust)",
	"go.sum": "go modules",
	"Gemfile.lock": "bundler (Ruby)",
	"composer.lock": "composer (PHP)",
	"pom.xml": "maven (Java)",
	"build.gradle": "gradle",
	"build.gradle.kts": "gradle",
};

function sections(output: string) {
	const found = new Map<string, string[]>();
	let current: string[] | undefined;
	for (const line of output.split("\n")) {
		if (line.startsWith("##")) {
			current = [];
			found.set(line.slice(2), current);
		} else if (line !== "" && current) current.push(line);
	}
	return found;
}

/** What the workspace looks like, so the agent does not spend its first steps finding out. */
export function renderOrientation(output: string, date: string) {
	const parts = sections(output);
	const get = (name: string) => parts.get(name) ?? [];
	const tree = get("tree");
	const lines = [`Today's date is ${date}.`];
	const fileCount = Number(get("files")[0]);
	if (tree.length > 0) {
		const shown = tree.slice(0, MAX_TREE_LINES);
		const more = tree.length > shown.length ? `\n[${tree.length - shown.length} more entries not shown]` : "";
		lines.push(
			`Layout of the workspace${fileCount > 0 ? ` (${fileCount} tracked files)` : ""}; folders end with /:`,
			`${shown.join("\n")}${more}`,
		);
	} else lines.push("The workspace is empty.");

	const managers = [...new Set(get("manager").flatMap((file) => (MANAGERS[file] ? [MANAGERS[file]] : [])))];
	if (managers.length > 0) lines.push(`Package manager or build tool, from the lockfiles: ${managers.join(", ")}.`);
	if (get("manager").includes("Makefile")) lines.push("There is a Makefile.");

	const scripts = get("scripts");
	if (scripts.length > 0) lines.push(`package.json scripts:\n${scripts.join("\n")}`);

	const git = get("git");
	const dirty = git.filter((line) => /^[ MADRCU?!]{2} /.test(line));
	const log = git.filter((line) => !/^[ MADRCU?!]{2} /.test(line));
	if (dirty.length > 0) lines.push(`Uncommitted changes you did not make (leave them alone):\n${dirty.join("\n")}`);
	if (log.length > 0) lines.push(`Recent commits:\n${log.join("\n")}`);

	const tools = get("tools");
	if (tools.length > 0) lines.push(`Installed in the sandbox: ${tools.join(", ")}.`);

	const text = lines.join("\n");
	return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n[cut]` : text;
}

/** A short description of the workspace for the system prompt. Empty when it cannot be read. */
export async function describeWorkspace(sandbox: Sandbox, date = new Date().toISOString().slice(0, 10)) {
	try {
		const result = await sandbox.exec(SCRIPT, { timeoutMs: 20_000 });
		if (result.exitCode !== 0 && result.stdout.trim() === "") return "";
		return `<workspace>\n${renderOrientation(result.stdout, date)}\n</workspace>`;
	} catch {
		return "";
	}
}
