import { describe, expect, it } from "vitest";
import { githubAccountCreatedAt, isOldEnough } from "./github-account";

const app = { clientId: "id", clientSecret: "secret" };
const answer = (body: unknown, status = 200) =>
	(async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe("githubAccountCreatedAt", () => {
	it("reads when the account was made", async () => {
		const found = await githubAccountCreatedAt(1, app, answer({ created_at: "2020-01-02T03:04:05Z" }));
		expect(found?.toISOString()).toBe("2020-01-02T03:04:05.000Z");
	});

	it("says nothing when GitHub does not answer well", async () => {
		expect(await githubAccountCreatedAt(1, app, answer({}, 403))).toBeNull();
		expect(await githubAccountCreatedAt(1, app, answer({ login: "x" }))).toBeNull();
		const offline = (async () => {
			throw new Error("offline");
		}) as typeof fetch;
		expect(await githubAccountCreatedAt(1, app, offline)).toBeNull();
	});
});

describe("isOldEnough", () => {
	it("counts whole days", () => {
		const now = new Date("2026-12-01T00:00:00Z");
		expect(isOldEnough(new Date("2026-11-01T00:00:00Z"), 30, now)).toBe(true);
		expect(isOldEnough(new Date("2026-11-01T00:00:01Z"), 30, now)).toBe(false);
	});
});
