import type { Sandbox } from "@prefill/sandbox";
import { shellQuote } from "../shell";

/** Looks at a file the agent just wrote. Returns text to add to the tool's result, or nothing. */
export type Diagnose = (path: string) => Promise<string>;

export const noDiagnostics: Diagnose = async () => "";

// A quick check of one file's syntax, only where the language's own tool is installed.
// A wrong edit then shows up in the same reply instead of many steps later.
const CHECKS: Record<string, { tool: string; command: (file: string) => string }> = {
	json: { tool: "node", command: (f) => `node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' ${f}` },
	js: { tool: "node", command: (f) => `node --check ${f}` },
	mjs: { tool: "node", command: (f) => `node --check ${f}` },
	cjs: { tool: "node", command: (f) => `node --check ${f}` },
	py: { tool: "python3", command: (f) => `python3 -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' ${f}` },
	sh: { tool: "sh", command: (f) => `sh -n ${f}` },
	rb: { tool: "ruby", command: (f) => `ruby -c ${f}` },
	go: { tool: "gofmt", command: (f) => `gofmt -e ${f} >/dev/null` },
	yml: { tool: "ruby", command: (f) => `ruby -ryaml -e 'YAML.load_file(ARGV[0])' ${f}` },
	yaml: { tool: "ruby", command: (f) => `ruby -ryaml -e 'YAML.load_file(ARGV[0])' ${f}` },
};

const MAX_NOTE_CHARS = 1_500;

/** A syntax check after each change. Never fails the edit; the note is advice. */
export function syntaxCheck(sandbox: Sandbox): Diagnose {
	return async (path) => {
		const check = CHECKS[path.split(".").at(-1)?.toLowerCase() ?? ""];
		if (!check) return "";
		const file = shellQuote(path);
		try {
			// `timeout` ends only this check. The sandbox's own timeout would kill everything.
			const result = await sandbox.exec(
				`command -v ${check.tool} >/dev/null 2>&1 || exit 0; timeout 10 sh -c ${shellQuote(check.command(file))} 2>&1`,
				{ timeoutMs: 30_000 },
			);
			if (result.exitCode === 0) return "";
			const detail = result.stdout.trim().slice(0, MAX_NOTE_CHARS);
			return `\n[syntax check failed after this change: ${detail || `exit code ${result.exitCode}`}]`;
		} catch {
			return "";
		}
	};
}
