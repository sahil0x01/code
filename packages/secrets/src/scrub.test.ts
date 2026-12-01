import { describe, expect, it } from "vitest";
import { scrubber, secretValuesFromEnv } from "./scrub";

describe("secretValuesFromEnv", () => {
	it("takes keys, secrets, tokens, passwords and database URL passwords", () => {
		const values = secretValuesFromEnv({
			VENICE_API_KEY: "venice-key-123456",
			BETTER_AUTH_SECRET: "auth-secret-abcdef",
			GITHUB_APP_PRIVATE_KEY_BASE64: "LS0tLS1CRUdJTi1wcml2YXRl",
			POSTGRES_PASSWORD: "pg-password-999",
			DATABASE_URL: "postgres://prefill:p%40ss-word-42@postgres:5432/prefill",
		});
		expect(values).toEqual(
			expect.arrayContaining([
				"venice-key-123456",
				"auth-secret-abcdef",
				"LS0tLS1CRUdJTi1wcml2YXRl",
				"pg-password-999",
				"p@ss-word-42",
			]),
		);
	});

	it("leaves limits, public values and short values alone", () => {
		expect(
			secretValuesFromEnv({
				RUN_MAX_TOKENS: "2000000000",
				MAX_RUNNING_PER_USER: "5",
				NEXT_PUBLIC_SENTRY_DSN: "https://public-key-123@errors.example.com/1",
				GITHUB_APP_ID: "12345678",
				SHORT_KEY: "abc",
				EMPTY_SECRET: "",
			}),
		).toEqual([]);
	});
});

describe("scrubber", () => {
	it("hides secrets in nested strings and keeps everything else", () => {
		const { deep } = scrubber(["venice-key-123456", "pg-password-999"]);
		const event = {
			message: "connect failed for postgres://u:pg-password-999@db",
			exception: { values: [{ value: "401 with key venice-key-123456", stacktrace: { frames: [{ lineno: 4 }] } }] },
			extra: { count: 3, ok: true, none: null },
		};
		expect(deep(event)).toEqual({
			message: "connect failed for postgres://u:[hidden]@db",
			exception: { values: [{ value: "401 with key [hidden]", stacktrace: { frames: [{ lineno: 4 }] } }] },
			extra: { count: 3, ok: true, none: null },
		});
		// The original is not changed.
		expect(event.message).toContain("pg-password-999");
	});

	it("survives objects that point at themselves", () => {
		const looped: Record<string, unknown> = { text: "token venice-key-123456" };
		looped.self = looped;
		const out = scrubber(["venice-key-123456"]).deep(looped);
		expect(out.text).toBe("token [hidden]");
	});
});
