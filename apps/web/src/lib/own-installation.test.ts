import { describe, expect, it } from "vitest";
import { ownInstallationRow } from "./own-installation";

const answer = (account: { id: number; login: string; type: string }, extra = {}) => ({
	id: 77,
	account,
	repository_selection: "selected",
	permissions: { contents: "write" },
	suspended_at: null,
	...extra,
});

describe("ownInstallationRow", () => {
	it("links the install on the user's own account", () => {
		expect(ownInstallationRow(answer({ id: 5, login: "sam", type: "User" }), 5, "u1")).toEqual({
			id: 77,
			userId: "u1",
			accountId: 5,
			accountLogin: "sam",
			accountType: "User",
			repositorySelection: "selected",
			permissions: { contents: "write" },
			suspendedAt: null,
		});
	});

	it("keeps a suspension", () => {
		const row = ownInstallationRow(
			answer({ id: 5, login: "sam", type: "User" }, { suspended_at: "2026-11-01T00:00:00Z" }),
			5,
			"u1",
		);
		expect(row?.suspendedAt?.toISOString()).toBe("2026-11-01T00:00:00.000Z");
	});

	it("refuses another account, even under the same login", () => {
		expect(ownInstallationRow(answer({ id: 6, login: "sam", type: "User" }), 5, "u1")).toBeNull();
	});

	it("refuses organizations", () => {
		expect(ownInstallationRow(answer({ id: 5, login: "acme", type: "Organization" }), 5, "u1")).toBeNull();
	});

	it("refuses an answer it does not understand", () => {
		expect(ownInstallationRow(null, 5, "u1")).toBeNull();
		expect(ownInstallationRow({ id: 77 }, 5, "u1")).toBeNull();
	});
});
