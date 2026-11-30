import { describe, expect, it } from "vitest";
import { canCreateRepos, createRepoError, newRepoSchema } from "./new-repo";

const valid = { installationId: "7", name: "my-app", description: "", visibility: "private" };

describe("newRepoSchema", () => {
	it("accepts a plain name and trims it", () => {
		expect(newRepoSchema.parse({ ...valid, name: " my_app.v2 " })).toMatchObject({
			installationId: 7,
			name: "my_app.v2",
		});
	});

	it.each(["", "my app", "owner/app", ".", "..", "app.git", "a".repeat(101)])("refuses the name %j", (name) => {
		expect(newRepoSchema.safeParse({ ...valid, name }).success).toBe(false);
	});

	it("refuses an unknown visibility", () => {
		expect(newRepoSchema.safeParse({ ...valid, visibility: "internal" }).success).toBe(false);
	});
});

describe("canCreateRepos", () => {
	it("needs repository creation to be granted", () => {
		expect(canCreateRepos({ repository_creation: "write" })).toBe(true);
		expect(canCreateRepos({ contents: "write" })).toBe(false);
	});
});

describe("createRepoError", () => {
	const failure = (status: number, message: string) => Object.assign(new Error(message), { status });

	it("names a repository that already exists", () => {
		const error = failure(422, "Repository creation failed: name already exists on this account");
		expect(createRepoError(error, "octo", "app")).toBe("octo already has a repository called app.");
	});

	it("points to GitHub when the app is refused", () => {
		expect(createRepoError(failure(403, "Resource not accessible by integration"), "octo", "app")).toContain(
			"Create it on GitHub",
		);
	});

	it("does not claim nothing happened after an unknown failure", () => {
		expect(createRepoError(new Error("socket hang up"), "octo", "app")).toContain("Check on GitHub");
	});
});
