import type { JobHelpers, Task } from "graphile-worker";
import { describe, expect, it, vi } from "vitest";
import { loadEnv } from "./env";
import { reported } from "./errors";

const helpers = {} as JobHelpers;

describe("reported", () => {
	it("reports a job's error with its name, and still throws it so the queue retries", async () => {
		const report = vi.fn();
		const boom = new Error("database went away");
		const failing: Task = async () => {
			throw boom;
		};
		const tasks = reported({ "sweep-runs": failing }, report);
		await expect(tasks["sweep-runs"]?.({}, helpers)).rejects.toBe(boom);
		expect(report).toHaveBeenCalledWith(boom, "sweep-runs");
	});

	it("reports nothing when a job succeeds", async () => {
		const report = vi.fn();
		const ok: Task = async () => {};
		await reported({ ok }, report).ok?.({}, helpers);
		expect(report).not.toHaveBeenCalled();
	});
});

describe("SENTRY_DSN", () => {
	const base = {
		DATABASE_URL: "postgres://u:p@localhost:5432/db",
		GITHUB_APP_ID: "1",
		GITHUB_APP_PRIVATE_KEY_BASE64: "x",
		ENV_ENCRYPTION_KEY: "x",
		VENICE_API_KEY: "x",
	};

	it("is off when empty or missing", () => {
		expect(loadEnv({ ...base, SENTRY_DSN: "" }).SENTRY_DSN).toBeUndefined();
		expect(loadEnv(base).SENTRY_DSN).toBeUndefined();
	});

	it("takes a DSN", () => {
		expect(loadEnv({ ...base, SENTRY_DSN: "https://key@errors.example.com/1" }).SENTRY_DSN).toBe(
			"https://key@errors.example.com/1",
		);
	});
});
