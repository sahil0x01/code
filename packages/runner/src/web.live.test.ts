import { createPlatformModel, parallelWeb, WEB_SEARCH_COST, workingBranchFor } from "@nullfuse/agent";
import { startGitRemote } from "@nullfuse/agent/testing";
import { createChat, creditBalance, listRuns, listRunSteps, MODEL_MARKUP, run } from "@nullfuse/db";
import { connect, Fixtures } from "@nullfuse/db/testing";
import { DockerDriver, dockerAvailable, ensureSandboxImage } from "@nullfuse/sandbox";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { executeRun } from "./execute";

// A real model and real web calls, so it costs a few cents and is opt-in. The repository is a
// local one, so nothing reaches GitHub. From this folder:
//   node --env-file=../../apps/worker/.env node_modules/vitest/vitest.mjs run src/web.live.test.ts
const veniceKey = process.env.VENICE_API_KEY;
const parallelKey = process.env.PARALLEL_API_KEY;
const enabled = Boolean(veniceKey && parallelKey) && (await dockerAvailable());

describe.skipIf(!enabled)("a run that uses the web, for real", () => {
	it("searches, reads, answers with a link and charges for it", async () => {
		const db = connect();
		const fixtures = new Fixtures(db);
		const docker = new DockerDriver();
		const image = await ensureSandboxImage();
		const remote = await startGitRemote(docker, image);
		try {
			const credits = 100_000_000;
			const userId = await fixtures.user({ credits });
			const projectId = await fixtures.project(userId);
			const created = await createChat(db, {
				userId,
				projectId,
				baseBranch: "main",
				model: "deepseek-flash",
				content:
					"Find out on the web which Node.js release line is the current Active LTS and its newest version. " +
					"Search, then read one official page to confirm. Write only the version number to NODE_VERSION.txt.",
			});
			if (!created.ok) throw new Error(created.reason);

			const result = await executeRun(
				{
					db,
					driver: docker,
					image,
					createModel: () => createPlatformModel("deepseek-flash", { apiKey: veniceKey }),
					web: parallelWeb({ apiKey: parallelKey ?? "" }),
					githubToken: async () => "unused-token",
					decryptEnvValue: () => "",
					author: { name: "Live Test", email: "live@example.test" },
					repoUrl: () => remote.url,
					creditHold: () => 5_000_000,
					limits: { maxSteps: 20, timeoutMs: 240_000, maxCost: 500_000 },
				},
				created.runId,
			);

			const [row] = await listRuns(db, userId, created.chatId);
			const steps = await listRunSteps(db, userId, created.runId);
			const calls = steps.flatMap((step) =>
				step.toolCalls.map((call) => ({
					name: call.name,
					input: JSON.stringify(call.input).slice(0, 200),
					failed: step.toolResults.find((r) => r.id === call.id)?.isError,
				})),
			);
			const saved = await remote.git(`show ${workingBranchFor(created.chatId)}:NODE_VERSION.txt`);
			const [stored] = await db.select().from(run).where(eq(run.id, created.runId));
			const spent = credits - (await creditBalance(db, userId));
			console.log({ result, calls, saved: saved.stdout, error: row?.error });
			console.log({ modelCost: stored?.modelCost, webCost: stored?.webCost, sandboxMs: stored?.sandboxMs, spent });
			console.log(steps.at(-1)?.text);

			expect(result).toMatchObject({ claimed: true, status: "succeeded" });
			const used = calls.filter((call) => ["web_search", "fetch_url"].includes(call.name) && !call.failed);
			expect(used.map((call) => call.name)).toContain("web_search");
			expect(stored?.webCost).toBe(used.length * WEB_SEARCH_COST);
			expect(saved.stdout).toMatch(/\d+\.\d+\.\d+/);
			expect(spent).toBeGreaterThan(Math.ceil((stored?.webCost ?? 0) * MODEL_MARKUP));
		} finally {
			await remote.sandbox.destroy();
			await fixtures.cleanup();
			await db.$client.end();
		}
	}, 300_000);
});
