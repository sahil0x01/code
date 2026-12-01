// Removes this process's own secret values from error reports before they leave it.

// Whole words only, so RUN_MAX_TOKENS (a number) is not taken for a token.
const SECRET_NAME = /(^|_)(KEY|SECRET|TOKEN|PASSWORD|PRIVATE)(_|$)/i;
const URL_NAMES = new Set(["DATABASE_URL", "SENTRY_DSN"]);
// Shorter values would match ordinary words and corrupt the report.
const MIN_LENGTH = 8;

/** The secret values in an environment: anything named like a key, plus passwords inside database URLs. */
export function secretValuesFromEnv(env: Record<string, string | undefined>) {
	const values: string[] = [];
	for (const [name, value] of Object.entries(env)) {
		if (!value || name.startsWith("NEXT_PUBLIC_")) continue;
		if (SECRET_NAME.test(name)) values.push(value);
		if (URL_NAMES.has(name) || name.endsWith("_DATABASE_URL")) {
			try {
				const url = new URL(value);
				if (url.password) values.push(decodeURIComponent(url.password));
			} catch {
				// Not a URL: nothing more to take from it.
			}
		}
	}
	return [...new Set(values.filter((value) => value.length >= MIN_LENGTH))].sort((a, b) => b.length - a.length);
}

/** Replaces every given value, in every string of an object, with "[hidden]". */
export function scrubber(secrets: string[]) {
	const values = secrets.filter((value) => value.length >= MIN_LENGTH);
	const text = (input: string) => values.reduce((out, value) => out.split(value).join("[hidden]"), input);
	const deep = <T>(value: T, seen = new WeakSet<object>()): T => {
		if (values.length === 0) return value;
		if (typeof value === "string") return text(value) as T;
		if (value === null || typeof value !== "object") return value;
		if (seen.has(value)) return value;
		seen.add(value);
		if (Array.isArray(value)) return value.map((item) => deep(item, seen)) as T;
		const out: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value)) out[key] = deep(item, seen);
		return out as T;
	};
	return { text, deep };
}
