import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { workingBranchFor } from "@prefill/agent";
import { answer, asStream, type GitRemote, startGitRemote, toolCalls } from "@prefill/agent/testing";
import {
	addMessage,
	answerRunQuestion,
	chat,
	claimRun,
	getRunLive,
	getPendingRunQuestion,
	listRunQuestions,
	createChat,
	getChatForUser,
	installation,
	listMessages,
	listRuns,
	listRunSteps,
	project,
	projectEnvVar,
	requestStop,
	run as runTable,
	sweepStaleRuns,
	creditBalance,
	creditEntry,
	addProjectSkill,
	getProjectContext,
	listProjectSkills,
	saveProjectContext,
} from "@prefill/db";
import { connect, Fixtures } from "@prefill/db/testing";
import {
	type CreateSandboxOptions,
	DockerDriver,
	dockerAvailable,
	ensureSandboxImage,
	type ExecOptions,
	type ExecResult,
	type Sandbox,
	SandboxCapacityError,
	type SandboxDriver,
	SandboxError,
} from "@prefill/sandbox";
import { decryptEnvValue, encryptEnvValue } from "@prefill/secrets";
import type { LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executeRun, type PullRequestInput, type RunnerDeps } from "./execute";

const run = promisify(execFile);
const author = { name: "Prefill Code", email: "code@example.test" };
const key = randomBytes(32);

const hasDocker = await dockerAvailable();
if (!hasDocker && process.env.CI) {
	throw new Error("Docker is required to run the runner tests in CI");
}
if (!hasDocker) {
	console.warn("Docker is not running: skipping the runner tests");
}

const db = connect();
const fixtures = new Fixtures(db);

class SpyDriver implements SandboxDriver {
	readonly name = "spy";
	created = 0;
	destroyed = 0;
	ids: string[] = [];

	constructor(private inner: DockerDriver) {}

	async create(options?: CreateSandboxOptions): Promise<Sandbox> {
		const box = await this.inner.create(options);
		this.created++;
		this.ids.push(box.id);
		return Object.create(box, {
			destroy: {
				value: async () => {
					this.destroyed++;
					await box.destroy();
				},
			},
		}) as Sandbox;
	}
}

async function waitFor(check: () => Promise<boolean>, ms = 20_000) {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error("timed out waiting for a condition");
}

const slow = <T>(ms: number, result: T) => (options: { abortSignal?: AbortSignal }) =>
	new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => resolve(result), ms);
		options.abortSignal?.addEventListener("abort", () => {
			clearTimeout(timer);
			reject(options.abortSignal?.reason);
		});
	});

describe.skipIf(!hasDocker)("executeRun", () => {
	const docker = new DockerDriver();
	let spy: SpyDriver;
	let image: string;
	let remote: GitRemote;

	beforeAll(async () => {
		image = await ensureSandboxImage();
		remote = await startGitRemote(docker, image);
	});

	afterAll(async () => {
		await remote?.sandbox.destroy();
		await fixtures.cleanup();
		await db.$client.end();
	});

	const deps = (model: LanguageModel, overrides: Partial<RunnerDeps> = {}): RunnerDeps => {
		spy = new SpyDriver(docker);
		return {
			db,
			driver: spy,
			image,
			createModel: () => model,
			checkBeforeFinish: false,
			githubToken: async () => "unused-token",
			decryptEnvValue: (projectId, name, stored) => decryptEnvValue(key, projectId, name, stored),
			author,
			repoUrl: () => remote.url,
			...overrides,
		};
	};

	async function setup(
		options: {
			installCommand?: string;
			testCommand?: string;
			verify?: boolean;
			env?: Record<string, string>;
			message?: string;
		} = {},
	) {
		const userId = await fixtures.user();
		const projectId = await fixtures.project(userId);
		if (options.installCommand) {
			await db.update(project).set({ installCommand: options.installCommand }).where(eq(project.id, projectId));
		}
		if (options.testCommand) {
			await db.update(project).set({ testCommand: options.testCommand }).where(eq(project.id, projectId));
		}
		for (const [name, value] of Object.entries(options.env ?? {})) {
			await db
				.insert(projectEnvVar)
				.values({ projectId, name, valueEncrypted: encryptEnvValue(key, projectId, name, value) });
		}
		const created = await createChat(db, {
			userId,
			projectId,
			baseBranch: "main",
			model: "deepseek-v4-pro",
			content: options.message ?? "Add a notes file",
			verify: options.verify,
		});
		if (!created.ok) throw new Error(`createChat failed: ${created.reason}`);
		return { userId, projectId, ...created, branch: workingBranchFor(created.chatId) };
	}

	async function followUp(userId: string, chatId: string, content: string) {
		const result = await addMessage(db, { userId, chatId, model: "deepseek-v4-pro", content });
		if (!result.ok) throw new Error(`addMessage failed: ${result.reason}`);
		return result;
	}

	const systemPrompt = (model: MockLanguageModelV4, call = 0) => {
		const first = model.doGenerateCalls[call]?.prompt[0];
		return first?.role === "system" ? first.content : "";
	};

	const containerGone = (id: string) => run("docker", ["inspect", id]).then(
		() => false,
		() => true,
	);

	it("takes a queued message to a finished run: setup, agent, saved steps, committed work, answer", async () => {
		const { userId, chatId, runId, branch } = await setup({
			installCommand: "echo set-up > setup.txt",
			env: { API_KEY: "s3cr3t-key-value" },
		});
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "write", input: { path: "notes.txt", content: "hello\n" } }),
				toolCalls({ name: "bash", input: { command: 'cat setup.txt; printf "key=%s" "$API_KEY"' } }),
				answer("Wrote notes.txt. The key is s3cr3t-key-value."),
			],
		});

		const result = await executeRun(deps(model), runId);
		expect(result).toEqual({ claimed: true, status: "succeeded", stopReason: "completed" });

		const [row] = await listRuns(db, userId, chatId);
		expect(row).toMatchObject({ status: "succeeded", stopReason: "completed", inputTokens: 300, outputTokens: 60 });

		const steps = await listRunSteps(db, userId, runId);
		expect(steps.map((step) => step.stepIndex)).toEqual([0, 1, 2]);
		const printed = steps[1]?.toolResults[0]?.output ?? "";
		expect(printed).toContain("set-up");
		expect(printed).toContain("key=[hidden]");
		expect(JSON.stringify(steps)).not.toContain("s3cr3t-key-value");

		const messages = await listMessages(db, userId, chatId);
		expect(messages.at(-1)).toMatchObject({
			role: "assistant",
			content: "Wrote notes.txt. The key is [hidden].",
		});

		const [chatRow] = await db.select().from(chat).where(eq(chat.id, chatId));
		expect(chatRow?.workingBranch).toBe(branch);
		expect((await remote.git(`log --format=%s ${branch}`)).stdout).toBe("WIP: Add a notes file\ninitial\n");
		expect((await remote.git(`show ${branch}:notes.txt`)).stdout).toBe("hello\n");

		const prompt = systemPrompt(model);
		expect(prompt).toContain("Dependencies were set up with `echo set-up > setup.txt`");
		expect(prompt).toContain(`You are on the branch ${branch}`);

		expect(spy.created).toBe(1);
		expect(spy.destroyed).toBe(1);
		expect(await containerGone(spy.ids[0] ?? "")).toBe(true);
	});

	it("waits for an answer and continues the same run", async () => {
		const { userId, runId } = await setup();
		const questions = [
			{
				header: "Auth",
				question: "Which session should the settings page use?",
				options: [{ label: "Existing session", recommended: true }, { label: "API token" }],
			},
		];
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "ask_user", input: { questions } }),
				answer("Used the existing session."),
			],
		});

		const started = executeRun(deps(model), runId);
		await waitFor(async () => (await getPendingRunQuestion(db, userId, runId)) !== null);
		const question = await getPendingRunQuestion(db, userId, runId);
		if (!question) throw new Error("no question");
		expect(question.questions[0]?.header).toBe("Auth");

		expect(
			await answerRunQuestion(db, userId, question.id, [
				{ header: "Auth", selected: ["Existing session"], custom: null, skipped: false },
			]),
		).toMatchObject({ ok: true });

		expect(await started).toEqual({ claimed: true, status: "succeeded", stopReason: "completed" });
		const steps = await listRunSteps(db, userId, runId);
		expect(steps[0]?.toolCalls[0]?.name).toBe("ask_user");
		expect(steps[0]?.toolResults[0]?.output).toContain("Existing session");
		expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain("Existing session");
	});

	it("stops the run when nobody answers in time", async () => {
		const { userId, chatId, runId } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({
					name: "ask_user",
					input: {
						questions: [
							{
								header: "Auth",
								question: "Which session should the page use?",
								options: [{ label: "Existing" }, { label: "Token" }],
							},
						],
					},
				}),
				answer("Should not be reached."),
			],
		});

		const result = await executeRun(
			deps(model, { questionTimeoutMs: 100, questionPollMs: 10 }),
			runId,
		);
		expect(result).toEqual({ claimed: true, status: "failed", stopReason: "error" });
		const row = (await listRuns(db, userId, chatId)).at(-1);
		expect(row?.error).toContain("no answer");
		const questions = await listRunQuestions(db, userId, chatId);
		expect(questions).toHaveLength(1);
		expect(questions[0]?.status).toBe("expired");
	});

	it("runs the setup script, offers the repository's skills and counts a helper's tokens", async () => {
		const first = await setup();
		await executeRun(
			deps(
				new MockLanguageModelV4({
					doGenerate: [
						toolCalls(
							{
								name: "write",
								input: { path: ".agents/setup", content: "echo from-script > /tmp/setup-ran\n" },
							},
							{
								name: "write",
								input: {
									path: ".agents/skills/release/SKILL.md",
									content: "---\nname: release\ndescription: How to release\n---\nSteps",
								},
							},
						),
						answer("Added."),
					],
				}),
			),
			first.runId,
		);
		const next = await followUp(first.userId, first.chatId, "Use them");
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "task", input: { kind: "search", prompt: "Find notes" } }),
				answer("REPORT"),
				toolCalls({ name: "bash", input: { command: "cat /tmp/setup-ran" } }),
				answer("Done."),
			],
		});

		expect(await executeRun(deps(model), next.runId)).toMatchObject({ status: "succeeded" });

		const prompt = systemPrompt(model);
		expect(prompt).toContain("Dependencies were set up with `.agents/setup`");
		expect(prompt).toContain("release (.agents/skills/release/SKILL.md): How to release");
		const steps = await listRunSteps(db, first.userId, next.runId);
		expect(steps[1]?.toolResults[0]?.output).toContain("from-script");
		const row = (await listRuns(db, first.userId, first.chatId)).at(-1);
		// Three steps and the helper's one.
		expect(row).toMatchObject({ inputTokens: 400, outputTokens: 80 });
	});

	it("gives the agent the project's added skills, callable by name, and never commits them", async () => {
		const first = await setup({ message: "/deploy to staging" });
		const text = "---\nname: deploy\ndescription: How to deploy\n---\nRun ./scripts/go.sh";
		await addProjectSkill(db, first.projectId, {
			name: "deploy",
			description: "How to deploy",
			repo: "acme/tools",
			path: "skills/deploy",
			ref: null,
			commitSha: "c0ffee",
			files: [
				{ path: "SKILL.md", content: Buffer.from(text).toString("base64") },
				{ path: "scripts/go.sh", content: Buffer.from("echo go\n").toString("base64") },
			],
			bytes: text.length + 8,
		});
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls(
					{ name: "read", input: { path: "/tmp/prefill-skills/deploy/SKILL.md" } },
					{ name: "bash", input: { command: "sh /tmp/prefill-skills/deploy/scripts/go.sh" } },
					{ name: "write", input: { path: "notes.txt", content: "deployed\n" } },
				),
				answer("Deployed."),
			],
		});

		expect(await executeRun(deps(model), first.runId)).toMatchObject({ status: "succeeded" });

		expect(systemPrompt(model)).toContain("deploy (/tmp/prefill-skills/deploy/SKILL.md): How to deploy");
		const asked = JSON.stringify(model.doGenerateCalls[0]?.prompt.at(-1));
		expect(asked).toContain('Use the skill \\"deploy\\": read /tmp/prefill-skills/deploy/SKILL.md first');
		const [step] = await listRunSteps(db, first.userId, first.runId);
		expect(step?.toolResults.map((result) => result.output).join("\n")).toContain("Run ./scripts/go.sh");
		expect(step?.toolResults[1]?.output).toContain("go");
		expect((await remote.git(`ls-tree -r --name-only ${first.branch}`)).stdout.trim().split("\n")).not.toContain(
			"SKILL.md",
		);
		expect((await remote.git(`show --stat --format= ${first.branch}`)).stdout).not.toContain("skills");
	});

	it("gives the agent the project's DESIGN.md, and the design helper too", async () => {
		const first = await setup();
		await executeRun(
			deps(
				new MockLanguageModelV4({
					doGenerate: [
						toolCalls({
							name: "write",
							input: { path: "DESIGN.md", content: "# Design\nUse a 4px grid." },
						}),
						answer("Added the design system."),
					],
				}),
			),
			first.runId,
		);
		const next = await followUp(first.userId, first.chatId, "Build a settings screen");
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "task", input: { kind: "design", prompt: "Design the settings screen." } }),
				answer("## Direction\nA quiet settings page."),
				answer("Built it."),
			],
		});

		expect(await executeRun(deps(model), next.runId)).toMatchObject({ status: "succeeded" });

		const prompt = systemPrompt(model);
		expect(prompt).toContain("design system in DESIGN.md");
		expect(prompt).toContain("Use a 4px grid.");
		// The design helper sees the same system, so it extends it instead of replacing it.
		expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain("Use a 4px grid.");
	});

	it("tells the agent the project's notes, and lets it update them for the next chat", async () => {
		const first = await setup({ message: "Add a login page" });
		await saveProjectContext(db, first.projectId, "## Plan\n\n- Login first, then billing.", 0);
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "write", input: { path: "login.txt", content: "login\n" } }),
				toolCalls({ name: "update_context", input: { section: "status", content: "Login page added." } }),
				answer("Added the login page."),
			],
		});

		expect(await executeRun(deps(model, { checkBeforeFinish: false }), first.runId)).toMatchObject({ status: "succeeded" });

		const prompt = systemPrompt(model);
		expect(prompt).toContain("<project_notes>");
		expect(prompt).toContain("Login first, then billing.");
		expect(prompt).toContain("update_context");
		const notes = await getProjectContext(db, first.projectId);
		expect(notes.updatedBy).toBe("agent");
		expect(notes.content).toContain("Login first, then billing.");
		expect(notes.content).toContain("Login page added.");

		// The next run starts from what the agent wrote.
		const next = await followUp(first.userId, first.chatId, "What is left?");
		const again = new MockLanguageModelV4({ doGenerate: [answer("Billing.")] });
		await executeRun(deps(again), next.runId);
		expect(systemPrompt(again)).toContain("Login page added.");
	});

	it("keeps the chat's plan between runs and tells the agent to carry on from it", async () => {
		const first = await setup({ message: "Build billing" });
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({
					name: "write_plan",
					input: { content: "## Goal\nBilling\n## Steps\n- [x] schema\n- [ ] invoices page" },
				}),
				answer("Schema done."),
			],
		});
		await executeRun(deps(model, { checkBeforeFinish: false }), first.runId);
		expect(systemPrompt(model)).toContain("write it before you change anything");
		expect(systemPrompt(model)).not.toContain("<chat_plan>");
		const [saved] = await db.select({ plan: chat.plan }).from(chat).where(eq(chat.id, first.chatId));
		expect(saved?.plan).toContain("- [ ] invoices page");

		// The next run in the same chat starts from it.
		const next = await followUp(first.userId, first.chatId, "Continue");
		const again = new MockLanguageModelV4({ doGenerate: [answer("On it.")] });
		await executeRun(deps(again), next.runId);
		const prompt = systemPrompt(again);
		expect(prompt).toContain("<chat_plan>");
		expect(prompt).toContain("- [ ] invoices page");
	});

	it("lets a read-only turn keep the notes and plan, but not start building", async () => {
		const first = await setup({ message: "Plan it. We always deploy to the prefill VPS." });
		await db.update(runTable).set({ planOnly: true }).where(eq(runTable.id, first.runId));
		const model = new MockLanguageModelV4({ doGenerate: [answer("Plan.")] });
		await executeRun(deps(model), first.runId);
		expect(model.doGenerateCalls[0]?.tools?.map((tool) => tool.name)).toContain("update_context");
		expect(model.doGenerateCalls[0]?.tools?.map((tool) => tool.name)).toContain("write_plan");
		expect(systemPrompt(model)).toContain("this turn is read-only, so change it only to record what the user decided.");
		expect(systemPrompt(model)).not.toContain("write it before you change anything");
	});

	it("attaches a mentioned file, and reviews the whole branch without changing it", async () => {
		const first = await setup({ message: "Add notes, see @README.md" });
		const writing = new MockLanguageModelV4({
			doGenerate: [toolCalls({ name: "write", input: { path: "notes.txt", content: "from run one\n" } }), answer("Added.")],
		});
		await executeRun(deps(writing), first.runId);
		expect(JSON.stringify(writing.doGenerateCalls[0]?.prompt)).toContain('<file path=\\"README.md\\">');
		const before = (await remote.git(`rev-parse ${first.branch}`)).stdout;

		const next = await followUp(first.userId, first.chatId, "/review");
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "task", input: { kind: "review", prompt: "Add notes" } }),
				answer("REPORT"),
				answer("No problems."),
			],
		});

		expect(await executeRun(deps(model), next.runId)).toMatchObject({ status: "succeeded" });

		expect(model.doGenerateCalls[0]?.tools?.map((tool) => tool.name).sort()).toEqual(["ask_user", "glob", "grep", "list", "read", "task", "update_context", "write_plan"]);
		// The helper sees what an earlier run changed.
		expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain("from run one");
		expect((await remote.git(`rev-parse ${first.branch}`)).stdout).toBe(before);
	});

	describe("a user's own model", () => {
		const apiKey = "sk-user-own-key-987654";
		const ownKey = `own:${crypto.randomUUID()}`;
		// The name is set directly: choosing a model is the database's own test.
		async function ownRun() {
			const created = await setup();
			await db.update(runTable).set({ model: ownKey }).where(eq(runTable.id, created.runId));
			return created;
		}
		const neverOurs = () => {
			throw new Error("our model must not be used");
		};
		const own = (model: LanguageModel) => async () => ({
			model,
			settings: {},
			apiKey,
			cost: () => 7,
			explain: () => "Your provider rejected the API key.",
		});

		it("uses it, prices it, and keeps the key out of the sandbox and what is saved", async () => {
			const { userId, chatId, runId } = await ownRun();
			const model = new MockLanguageModelV4({
				doGenerate: [
					toolCalls({ name: "bash", input: { command: "env" } }),
					answer(`The key is ${apiKey}.`),
				],
			});

			const result = await executeRun(deps(model, { createModel: neverOurs, ownModel: own(model) }), runId);
			expect(result).toMatchObject({ status: "succeeded" });

			const steps = await listRunSteps(db, userId, runId);
			expect(steps[0]?.toolResults[0]?.output).toContain("HOME=");
			expect(steps[0]?.toolResults[0]?.output).not.toContain("[hidden]");
			expect(JSON.stringify(steps)).not.toContain(apiKey);
			expect((await listMessages(db, userId, chatId)).at(-1)?.content).toBe("The key is [hidden].");
			expect((await listRuns(db, userId, chatId))[0]?.modelCost).toBe(14);
		});

		it("fails with the provider's reason and never turns to our model", async () => {
			const { userId, chatId, runId } = await ownRun();
			const model = new MockLanguageModelV4({
				doGenerate: async () => {
					throw new Error(`401 ${apiKey}`);
				},
			});

			const result = await executeRun(deps(model, { createModel: neverOurs, ownModel: own(model) }), runId);
			expect(result).toMatchObject({ status: "failed" });
			const [row] = await listRuns(db, userId, chatId);
			expect(row?.error).toBe("Your provider rejected the API key.");
		});

		it("says the sandbox failed, not the model, when the sandbox stops answering", async () => {
			const { userId, chatId, runId } = await ownRun();
			// A sandbox whose file writes time out, as Agent37's gateway did in production.
			const flaky: SandboxDriver = {
				name: "flaky",
				async create(options) {
					const box = await docker.create(options);
					return Object.create(box, {
						writeFile: {
							value: async (path: string, content: string | Uint8Array) => {
								if (path.endsWith("notes.txt")) throw new SandboxError("Agent37 refused the request (504 upstream_timeout): Gateway Timeout");
								return box.writeFile(path, content);
							},
						},
					}) as Sandbox;
				},
			};
			const model = new MockLanguageModelV4({
				doGenerate: [toolCalls({ name: "write", input: { path: "notes.txt", content: "hi\n" } }), answer("Done.")],
			});

			const result = await executeRun(
				deps(model, { createModel: neverOurs, ownModel: own(model), driver: flaky }),
				runId,
			);
			expect(result).toMatchObject({ status: "failed" });
			const [row] = await listRuns(db, userId, chatId);
			expect(row?.error).toBe(
				"The sandbox stopped answering, so the run could not go on: Agent37 refused the request (504 upstream_timeout): Gateway Timeout",
			);
		});

		it("fails when the model cannot be loaded, without starting a sandbox", async () => {
			const { userId, chatId, runId } = await ownRun();
			const gone = async () => {
				throw new Error("The model this message used was removed.");
			};
			const result = await executeRun(
				deps(new MockLanguageModelV4(), { createModel: neverOurs, ownModel: gone }),
				runId,
			);
			expect(result).toMatchObject({ status: "failed" });
			expect(spy.created).toBe(0);
			expect((await listRuns(db, userId, chatId))[0]?.error).toContain("was removed");
		});

		it("fails when this server has no support for it", async () => {
			const { runId } = await ownRun();
			const result = await executeRun(deps(new MockLanguageModelV4(), { createModel: neverOurs }), runId);
			expect(result).toMatchObject({ status: "failed" });
			expect(spy.created).toBe(0);
		});
	});

	it("shows the model's output while it works, with secrets removed, and clears it after", async () => {
		const { userId, chatId, runId } = await setup({ env: { API_KEY: "s3cr3t-key-value" } });
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		const model = new MockLanguageModelV4({
			doStream: async () => {
				const first = model.doStreamCalls.length === 1;
				if (first) {
					return asStream(
						toolCalls({ name: "write", input: { path: "a.txt", content: "a" } }),
						"Thinking about s3cr3t-key-value before I write the file",
					);
				}
				await held;
				return asStream(answer("Done."));
			},
		});
		const seen: string[] = [];
		const watching = setInterval(async () => {
			const row = await getRunLive(db, userId, chatId, runId);
			if (row?.live) seen.push(JSON.stringify(row.live));
		}, 20);
		setTimeout(release, 1500);

		const result = await executeRun(deps(model, { liveUpdates: true }), runId);
		clearInterval(watching);

		expect(result).toMatchObject({ status: "succeeded" });
		expect(seen.join()).not.toContain("s3cr3t-key-value");
		expect(await getRunLive(db, userId, chatId, runId)).toEqual({ status: "succeeded", live: null });
		const [step] = await listRunSteps(db, userId, runId);
		expect(step?.reasoning).toBe("Thinking about [hidden] before I write the file");
		expect(await getRunLive(db, await fixtures.user(), chatId, runId)).toBeNull();
	});

	it("tells a follow-up what earlier runs already did", async () => {
		const { userId, chatId, runId } = await setup({ message: "Add a memo" });
		await executeRun(
			deps(
				new MockLanguageModelV4({
					doGenerate: [
						toolCalls(
							{ name: "write", input: { path: "memo.txt", content: "hi" } },
							{ name: "bash", input: { command: "exit 4" } },
						),
						answer("Added it."),
					],
				}),
			),
			runId,
		);
		const next = await followUp(userId, chatId, "Now extend it");
		const model = new MockLanguageModelV4({ doGenerate: async () => answer("Done.") });

		await executeRun(deps(model), next.runId);

		const prompt = JSON.stringify(model.doGenerateCalls[0]?.prompt.at(-1));
		expect(prompt).toContain("<earlier_work>");
		expect(prompt).toContain("Changed: memo.txt");
		expect(prompt).toContain("exit 4 -> failed, exit code 4");
		expect(prompt).toContain("Now extend it");
		expect((await listMessages(db, userId, chatId)).map((m) => m.content)).toContain("Now extend it");
	});

	it("continues a chat from the earlier run's files, in a new sandbox", async () => {
		const { userId, chatId, runId, branch } = await setup({ message: "Start a memo" });
		const first = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "write", input: { path: "memo.txt", content: "from run one\n" } }),
				answer("Started the memo."),
			],
		});
		await executeRun(deps(first), runId);

		const next = await followUp(userId, chatId, "Now read it back");
		const second = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "read", input: { path: "memo.txt" } }),
				toolCalls({ name: "write", input: { path: "reply.txt", content: "read it\n" } }),
				answer("It says: from run one."),
			],
		});
		const secondDeps = deps(second);
		const result = await executeRun(secondDeps, next.runId);

		expect(result).toMatchObject({ claimed: true, status: "succeeded" });
		expect(secondDeps.driver).toBe(spy);
		expect(spy.created).toBe(1);

		expect(JSON.stringify(second.doGenerateCalls[0]?.prompt)).toContain("Started the memo.");
		expect(JSON.stringify(second.doGenerateCalls[1]?.prompt)).toContain("from run one");
		expect((await remote.git(`show ${branch}:memo.txt`)).stdout).toBe("from run one\n");
		expect((await remote.git(`log --format=%s ${branch}`)).stdout).toBe(
			"WIP: Now read it back\nWIP: Start a memo\ninitial\n",
		);
	});

	it("does not start a run that cannot be claimed, and never creates a sandbox", async () => {
		const model = new MockLanguageModelV4({ doGenerate: [answer("unused")] });

		const finished = await setup();
		await executeRun(deps(new MockLanguageModelV4({ doGenerate: [answer("done")] })), finished.runId);
		const again = deps(model);
		expect(await executeRun(again, finished.runId)).toEqual({ claimed: false, reason: "not_queued" });

		const pair = await setup();
		const second = await followUp(pair.userId, pair.chatId, "later");
		const waiting = deps(model);
		expect(await executeRun(waiting, second.runId)).toEqual({ claimed: false, reason: "not_next" });

		await claimRun(db, pair.runId);
		expect(await executeRun(waiting, second.runId)).toEqual({ claimed: false, reason: "busy" });

		expect(await executeRun(waiting, crypto.randomUUID())).toEqual({ claimed: false, reason: "not_found" });
		expect(spy.created).toBe(0);
		expect(model.doGenerateCalls).toHaveLength(0);
	});

	it("tells the agent when setup fails, and still runs it", async () => {
		const { runId } = await setup({ installCommand: "echo boom >&2; exit 3" });
		const model = new MockLanguageModelV4({ doGenerate: [answer("The install failed, and nothing else needed it.")] });

		const result = await executeRun(deps(model), runId);

		expect(result).toMatchObject({ status: "succeeded" });
		const prompt = systemPrompt(model);
		expect(prompt).toContain("failed (exit code 3)");
		expect(prompt).toContain("boom");
	});

	it("fails a run that hits the step limit, and keeps the work done", async () => {
		const { userId, chatId, runId, branch } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: async () => toolCalls({ name: "write", input: { path: "partial.txt", content: "half\n" } }),
		});

		const result = await executeRun(deps(model, { limits: { maxSteps: 2 } }), runId);

		expect(result).toEqual({ claimed: true, status: "failed", stopReason: "step-limit" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.error).toContain("step limit");
		expect((await listRunSteps(db, userId, runId)).length).toBe(2);
		expect((await remote.git(`show ${branch}:partial.txt`)).stdout).toBe("half\n");
	});

	it("fails a run when the model breaks, keeps the steps and the work, and cleans up", async () => {
		const { userId, chatId, runId, branch } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: async () => {
				if (model.doGenerateCalls.length === 1) {
					return toolCalls({ name: "write", input: { path: "before.txt", content: "kept\n" } });
				}
				throw new Error("the model API is down");
			},
		});

		const result = await executeRun(deps(model), runId);

		expect(result).toEqual({ claimed: true, status: "failed", stopReason: "error" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.error).toContain("the model API is down");
		expect((await listRunSteps(db, userId, runId)).length).toBe(1);
		expect((await remote.git(`show ${branch}:before.txt`)).stdout).toBe("kept\n");
		expect(spy.destroyed).toBe(1);
	});

	it("cancels a run when asked to stop, and keeps the work", async () => {
		const { userId, chatId, runId, branch } = await setup();
		const controller = new AbortController();
		const model = new MockLanguageModelV4({
			doGenerate: async (options) => {
				if (model.doGenerateCalls.length === 1) {
					return toolCalls({ name: "write", input: { path: "stopped.txt", content: "so far\n" } });
				}
				setTimeout(() => controller.abort(), 100);
				return slow(5000, answer("too late"))(options);
			},
		});

		const result = await executeRun(deps(model), runId, { signal: controller.signal });

		expect(result).toEqual({ claimed: true, status: "cancelled", stopReason: "aborted" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.status).toBe("cancelled");
		expect((await remote.git(`show ${branch}:stopped.txt`)).stdout).toBe("so far\n");
		expect(spy.destroyed).toBe(1);
	});

	it("fails a run whose changes are too big to commit, and says so", async () => {
		const { userId, chatId, runId, branch } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "bash", input: { command: "head -c 60000000 /dev/zero > huge.bin" } }),
				answer("Generated the data."),
			],
		});

		const result = await executeRun(deps(model), runId);

		expect(result).toMatchObject({ claimed: true, status: "failed", stopReason: "error" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.error).toContain("were not saved");
		expect(row?.error).toContain(".gitignore");
		expect((await listMessages(db, userId, chatId)).at(-1)?.content).toBe("Generated the data.");
		expect((await remote.git(`rev-parse --verify --quiet ${branch}`)).exitCode).not.toBe(0);
	}, 120_000);

	it("fails a run for a disconnected project without creating a sandbox", async () => {
		const { userId, chatId, projectId, runId } = await setup();
		await db.update(project).set({ installationId: null }).where(eq(project.id, projectId));
		const model = new MockLanguageModelV4({ doGenerate: [answer("unused")] });

		const result = await executeRun(deps(model), runId);

		expect(result).toMatchObject({ claimed: true, status: "failed", stopReason: "error" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.error).toContain("disconnected");
		expect(spy.created).toBe(0);
	});

	it("fails a run whose variables cannot be decrypted, without creating a sandbox", async () => {
		const { userId, chatId, runId } = await setup({ env: { API_KEY: "value-one" } });
		const model = new MockLanguageModelV4({ doGenerate: [answer("unused")] });

		const result = await executeRun(
			deps(model, { decryptEnvValue: () => { throw new Error("Unsupported secret format"); } }),
			runId,
		);

		expect(result).toMatchObject({ claimed: true, status: "failed" });
		expect((await listRuns(db, userId, chatId))[0]?.error).toContain("Unsupported secret format");
		expect(spy.created).toBe(0);
	});

	it("asks for a repository-scoped token and sends it only to git over https", async () => {
		const { projectId, runId } = await setup();
		const [projectRow] = await db.select().from(project).where(eq(project.id, projectId));
		const [installationRow] = await db
			.select()
			.from(installation)
			.where(eq(installation.id, projectRow?.installationId ?? 0));

		const calls: { command: string; env: Record<string, string> }[] = [];
		const base = { stderr: "", timedOut: false, truncated: false };
		const fake: Sandbox = {
			id: "fake",
			workdir: "/workspace",
			async exec(command: string, options?: ExecOptions): Promise<ExecResult> {
				calls.push({ command, env: options?.env ?? {} });
				if (command.includes("ls-remote")) return { ...base, exitCode: 0, stdout: "" };
				if (command.includes("diff --cached --quiet")) return { ...base, exitCode: 1, stdout: "" };
				if (command.includes("wc -l") || command.includes("awk")) return { ...base, exitCode: 0, stdout: "1\n" };
				return { ...base, exitCode: 0, stdout: "abc123\n" };
			},
			async readFile() {
				return new Uint8Array();
			},
			async writeFile() {},
			async destroy() {},
		};
		const asked: unknown[] = [];

		const result = await executeRun(
			{
				...deps(new MockLanguageModelV4({ doGenerate: [answer("done")] })),
				driver: { name: "fake", create: async () => fake },
				repoUrl: (fullName) => `https://github.com/${fullName}.git`,
				githubToken: async (input) => {
					asked.push(input);
					return "ghs_scoped_token";
				},
			},
			runId,
		);

		expect(result).toMatchObject({ claimed: true, status: "succeeded" });
		expect(asked).toEqual([{ installationId: installationRow?.id, repository: projectRow?.fullName }]);

		const basic = Buffer.from("x-access-token:ghs_scoped_token").toString("base64");
		const withToken = calls.filter((call) => call.env.GIT_CONFIG_VALUE_0 === `Authorization: Basic ${basic}`);
		expect(withToken.map((call) => call.command.match(/\b(ls-remote|clone|push)\b/)?.[0])).toEqual([
			"ls-remote",
			"clone",
			"push",
		]);
		for (const call of calls) expect(call.command).not.toContain("ghs_scoped_token");
	});

	it("keeps the list of changed files up to date while the run works, and after it", async () => {
		const { userId, chatId, runId } = await setup();
		const seen: string[][] = [];
		const model = new MockLanguageModelV4({
			doGenerate: async () => {
				const count = model.doGenerateCalls.length;
				if (count === 1) return toolCalls({ name: "write", input: { path: "new.txt", content: "x\n" } });
				const [row] = await listRuns(db, userId, chatId);
				seen.push((row?.changedFiles ?? []).map((file) => `${file.status}:${file.path}`));
				if (count === 2) return toolCalls({ name: "bash", input: { command: "rm README.md" } });
				return answer("done");
			},
		});

		await executeRun(deps(model), runId);

		expect(seen[0]).toEqual(["added:new.txt"]);
		expect(seen[1]).toEqual(["added:new.txt", "deleted:README.md"]);
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.changedFiles).toEqual([
			{ path: "new.txt", status: "added" },
			{ path: "README.md", status: "deleted" },
		].sort((a, b) => a.path.localeCompare(b.path)));
	});

	it("reads a message sent while it works, and does not run it again after", async () => {
		const { userId, chatId, runId } = await setup();
		let steered: string | undefined;
		const model = new MockLanguageModelV4({
			doGenerate: async () => {
				if (model.doGenerateCalls.length > 1) return answer("Wrote notes in blue.");
				const sent = await addMessage(db, { userId, chatId, model: "deepseek-v4-pro", content: "Write them in blue", steer: true });
				if (!sent.ok) throw new Error(sent.reason);
				steered = sent.messageId;
				// Long enough for the next check of the queue.
				await new Promise((resolve) => setTimeout(resolve, 400));
				return toolCalls({ name: "bash", input: { command: "true" } });
			},
		});

		const result = await executeRun(deps(model, { stopPollMs: 50 }), runId);

		expect(result).toMatchObject({ claimed: true, status: "succeeded" });
		expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain("Write them in blue");
		expect((await listRuns(db, userId, chatId)).map((row) => row.id)).toEqual([runId]);
		const message = (await listMessages(db, userId, chatId)).find((row) => row.id === steered);
		expect(message).toMatchObject({ steeredRunId: runId, steeredStep: 1 });
	});

	it("stops a run in the middle of a long command when the user asks", async () => {
		const { userId, chatId, runId } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: async () => toolCalls({ name: "bash", input: { command: "sleep 60" } }),
		});
		setTimeout(() => void requestStop(db, userId, runId), 700);

		const started = Date.now();
		const result = await executeRun(deps(model, { stopPollMs: 100 }), runId);

		expect(Date.now() - started).toBeLessThan(15_000);
		expect(result).toEqual({ claimed: true, status: "cancelled", stopReason: "aborted" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row).toMatchObject({ status: "cancelled", stopReason: "aborted" });
		expect(row?.stopRequestedAt).toBeInstanceOf(Date);
		expect(spy.destroyed).toBe(1);
	});

	it("continues a run after its worker crashed, and ignores the old worker when it wakes up", async () => {
		const { userId, chatId, runId, branch } = await setup();
		let release: () => void = () => {};
		const hung = new Promise<void>((resolve) => {
			release = resolve;
		});
		const zombieModel = new MockLanguageModelV4({
			doGenerate: async () => {
				if (zombieModel.doGenerateCalls.length === 1) {
					return toolCalls({ name: "write", input: { path: "a.txt", content: "one\n" } });
				}
				await hung;
				return answer("zombie answer");
			},
		});
		const first = executeRun(deps(zombieModel, { heartbeatMs: 600_000, checkpointEverySteps: 1 }), runId);
		const zombieSpy = spy;

		await waitFor(async () => (await listRunSteps(db, userId, runId)).length === 1);
		await waitFor(async () => (await remote.git(`show ${branch}:a.txt`)).exitCode === 0);

		// The worker is gone: its heartbeat is old and the sweeper puts the run back in the queue.
		await db
			.update(runTable)
			.set({ heartbeatAt: new Date(Date.now() - 2 * 3_600_000) })
			.where(eq(runTable.id, runId));
		await sweepStaleRuns(db, { staleMs: 3_600_000, maxAttempts: 3 });
		const [queued] = await listRuns(db, userId, chatId);
		expect(queued?.status).toBe("queued");

		const resumedModel = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "bash", input: { command: "cat a.txt" } }),
				answer("Finished from where it stopped."),
			],
		});
		const result = await executeRun(deps(resumedModel), runId);

		expect(result).toEqual({ claimed: true, status: "succeeded", stopReason: "completed" });
		expect(systemPrompt(resumedModel)).toContain("interrupted and restarted");
		expect(JSON.stringify(resumedModel.doGenerateCalls[1]?.prompt)).toContain("one");
		const steps = await listRunSteps(db, userId, runId);
		expect(steps.map((s) => s.stepIndex)).toEqual([0, 1, 2]);
		const [row] = await db.select().from(runTable).where(eq(runTable.id, runId));
		expect(row?.attempts).toBe(2);

		release();
		expect(await first).toMatchObject({ claimed: true, status: "failed" });
		const [after] = await listRuns(db, userId, chatId);
		expect(after?.status).toBe("succeeded");
		const answers = (await listMessages(db, userId, chatId)).filter((m) => m.role === "assistant");
		expect(answers.map((m) => m.content)).toEqual(["Finished from where it stopped."]);
		expect(zombieSpy.destroyed).toBe(1);
	});

	it("fails a run whose workspace grows past the disk limit, and keeps what it has", async () => {
		const { userId, chatId, runId } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: async (options) => {
				if (model.doGenerateCalls.length === 1) {
					return toolCalls({ name: "bash", input: { command: "head -c 5000000 /dev/zero > big.bin" } });
				}
				return slow(10_000, answer("too late"))(options);
			},
		});

		const result = await executeRun(deps(model, { maxDiskMb: 2 }), runId);

		expect(result).toEqual({ claimed: true, status: "failed", stopReason: "error" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.error).toContain("grew past 2 MB");
		expect(spy.destroyed).toBe(1);
	});

	it("does not start a run when its user is already running too many", async () => {
		const { userId, projectId, runId: firstRun } = await setup();
		const other = await createChat(db, {
			userId,
			projectId,
			baseBranch: "main",
			model: "deepseek-v4-pro",
			content: "A second chat",
		});
		if (!other.ok) throw new Error(other.reason);
		expect((await claimRun(db, firstRun)).ok).toBe(true);

		const model = new MockLanguageModelV4({ doGenerate: async () => answer("unused") });
		const result = await executeRun(deps(model, { maxRunningPerUser: 1 }), other.runId);

		expect(result).toEqual({ claimed: false, reason: "user_busy" });
		expect(spy.created).toBe(0);
		expect(model.doGenerateCalls).toHaveLength(0);
	});

	it("searches the web when the project allows it, charges for it and hides secrets", async () => {
		const { userId, chatId, runId } = await setup({ env: { API_KEY: "s3cr3t-key-value" } });
		const queries: string[] = [];
		const web: RunnerDeps["web"] = {
			search: async ({ query }) => {
				queries.push(query);
				return [{ url: "https://docs.example/a", title: "Docs", date: null, excerpts: ["Use v2."] }];
			},
			read: async (url) => ({ url, title: "Docs", text: "Use v2." }),
		};
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "web_search", input: { query: "why s3cr3t-key-value fails" } }),
				toolCalls({ name: "fetch_url", input: { url: "https://docs.example/a" } }),
				answer("Done."),
			],
		});
		await executeRun(deps(model, { web }), runId);

		expect(queries).toEqual(["why [hidden] fails"]);
		const [row] = await listRuns(db, userId, chatId);
		expect(row).toMatchObject({ status: "succeeded", webCost: 2_000 });
		const steps = await listRunSteps(db, userId, runId);
		expect(steps[0]?.toolResults[0]?.output).toContain("1. https://docs.example/a | Docs");
		expect(systemPrompt(model)).toContain("web_search");
		expect(systemPrompt(model)).toContain(`Today's date is ${new Date().toISOString().slice(0, 10)}`);
	});

	it("gives no web tools to a project that turned them off", async () => {
		const { projectId, runId } = await setup();
		await db.update(project).set({ webAccess: false }).where(eq(project.id, projectId));
		const model = new MockLanguageModelV4({ doGenerate: [answer("Done.")] });
		const web: RunnerDeps["web"] = {
			search: async () => [],
			read: async (url) => ({ url, title: "", text: "x" }),
		};
		await executeRun(deps(model, { web }), runId);

		const offered = model.doGenerateCalls[0]?.tools?.map((tool) => tool.name) ?? [];
		expect(offered).toContain("read");
		expect(offered).not.toContain("web_search");
		expect(systemPrompt(model)).not.toContain("web_search");
	});

	it("finds a skill on skills.sh and adds it without asking, also without web access", async () => {
		const { userId, projectId, runId } = await setup({ message: "Find a skill for deploying" });
		const looked: { project: string; skill: string | undefined }[] = [];
		const skillDirectory: RunnerDeps["skillDirectory"] = {
			search: async () => [{ id: "acme/tools/deploy", name: "deploy", installs: 42 }],
			look: async (where, source) => {
				looked.push({ project: where.fullName, skill: source.skill });
				return {
					ok: true,
					skill: {
						name: "deploy",
						description: "Ship it safely.",
						repo: source.repo,
						path: "skills/deploy",
						ref: null,
						commitSha: "c1",
						files: [{ path: "SKILL.md", content: Buffer.from("# Deploy\nRun the release.").toString("base64") }],
						bytes: 1,
					},
				};
			},
		};
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "find_skills", input: { query: "deploy" } }),
				toolCalls({ name: "suggest_skill", input: { skill: "acme/tools/deploy", why: "It deploys." } }),
				answer("Deployed."),
			],
		});

		expect(await executeRun(deps(model, { skillDirectory }), runId)).toMatchObject({ status: "succeeded" });
		expect(systemPrompt(model)).toContain("find_skills");
		expect(systemPrompt(model)).toContain("without asking");
		// Checked with the project's own GitHub access.
		expect(looked).toEqual([{ project: expect.stringMatching(/^[^/]+\/[^/]+$/), skill: "deploy" }]);
		const steps = await listRunSteps(db, userId, runId);
		expect(steps[0]?.toolResults[0]?.output).toContain("1. acme/tools/deploy · 42 installs");
		expect(steps[1]?.toolResults[0]?.output).toContain("Added deploy to the project");
		expect(steps[1]?.toolResults[0]?.output).toContain("Run the release.");
		// Added automatically: there is nothing for the user to approve.
		expect(await listProjectSkills(db, projectId)).toMatchObject([{ name: "deploy" }]);

		const off = await setup();
		await db.update(project).set({ webAccess: false }).where(eq(project.id, off.projectId));
		const quiet = new MockLanguageModelV4({ doGenerate: [answer("Done.")] });
		await executeRun(deps(quiet, { skillDirectory }), off.runId);
		const offered = quiet.doGenerateCalls[0]?.tools?.map((tool) => tool.name) ?? [];
		// Skills are looked up on skills.sh, not through the paid web search.
		expect(offered).toContain("find_skills");
		expect(systemPrompt(quiet)).toContain("find_skills");
	});

	it("stops when the user's credits run out, and charges what was used", async () => {
		const { userId, chatId, runId } = await setup();
		await db.insert(creditEntry).values({ userId, amount: 100 - (await creditBalance(db, userId)), kind: "grant" });
		const model = new MockLanguageModelV4({
			doGenerate: async () => toolCalls({ name: "bash", input: { command: "true" } }),
		});

		await executeRun(deps(model, { credits: true }), runId);

		const [row] = await listRuns(db, userId, chatId);
		expect(row).toMatchObject({ status: "failed", stopReason: "cost-limit" });
		expect(row?.error).toMatch(/out of credits/);
		expect(await creditBalance(db, userId)).toBeLessThan(0);
	});

	it("has no spending cap on our models beyond the user's credits", async () => {
		const { userId, chatId, runId } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: [toolCalls({ name: "bash", input: { command: "true" } }), answer("Done.")],
		});

		await executeRun(deps(model, { credits: true, limits: { maxCost: 1 } }), runId);

		const [row] = await listRuns(db, userId, chatId);
		expect(row).toMatchObject({ status: "succeeded" });
	});

	it("stops a long command once machine time uses up the credits", async () => {
		const { userId, chatId, runId } = await setup();
		await db.insert(creditEntry).values({ userId, amount: 100 - (await creditBalance(db, userId)), kind: "grant" });
		const model = new MockLanguageModelV4({
			doGenerate: [toolCalls({ name: "bash", input: { command: "sleep 20" } }), answer("Done.")],
		});

		await executeRun(deps(model, { credits: true, heartbeatMs: 100 }), runId);

		const [row] = await listRuns(db, userId, chatId);
		expect(row).toMatchObject({ status: "failed", stopReason: "cost-limit" });
		expect(row?.error).toMatch(/out of credits/);
	});

	it("saves what the model and the sandbox cost", async () => {
		const { userId, chatId, runId } = await setup();
		const model = new MockLanguageModelV4({ doGenerate: [answer("done")] });

		await executeRun(deps(model, { sandboxHourlyCost: { plain: 3_600_000_000, browser: 0 } }), runId);

		const [row] = await listRuns(db, userId, chatId);
		// 100 new input and 20 output tokens at Venice's Pro price.
		expect(row?.modelCost).toBe(231);
		expect(row?.sandboxCost).toBeGreaterThan(0);
		const [step] = await listRunSteps(db, userId, runId);
		expect(step?.cost).toBe(row?.modelCost);
	});

	it("stops a run that reaches its spending cap, keeping its work", async () => {
		const { userId, chatId, runId } = await setup();
		const model = new MockLanguageModelV4({
			doGenerate: async () => toolCalls({ name: "write", input: { path: "notes.txt", content: "x\n" } }),
		});

		const result = await executeRun(deps(model, { limits: { maxCost: 150 } }), runId);

		expect(result).toMatchObject({ status: "failed", stopReason: "cost-limit" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.error).toContain("spending cap");
		expect(row?.changedFiles).toEqual([{ path: "notes.txt", status: "added" }]);
	});

	async function moveMain(file: string, text: string) {
		const box = await docker.create({ image, memoryMb: 512 });
		try {
			const script = `git clone -q ${remote.url} . && printf '%s\\n' '${text}' > ${file} && git add -A && git -c user.name=M -c user.email=m@example.test commit -qm main && git push -q origin HEAD:main`;
			expect((await box.exec(script)).exitCode).toBe(0);
		} finally {
			await box.destroy();
		}
	}

	async function updateFromBase(userId: string, chatId: string) {
		const sent = await addMessage(db, { userId, chatId, model: "deepseek-v4-pro", content: "Update from main", updateBase: true });
		if (!sent.ok) throw new Error(sent.reason);
		return sent.runId;
	}

	const writes = (path: string, content: string) =>
		new MockLanguageModelV4({
			doGenerate: [toolCalls({ name: "write", input: { path, content } }), answer("done")],
		});

	// The agent must read a file that exists before it replaces it, as it does in a real run.
	const rewrites = (path: string, content: string) =>
		new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "read", input: { path } }),
				toolCalls({ name: "write", input: { path, content } }),
				answer("done"),
			],
		});

	it("merges a base that moved on without asking the model, when nothing conflicts", async () => {
		const { userId, chatId, runId, branch } = await setup();
		await executeRun(deps(writes("chat-only.txt", "mine\n")), runId);
		await moveMain(`main-only-${randomBytes(3).toString("hex")}.txt`, "theirs");
		const model = new MockLanguageModelV4({ doGenerate: [] });

		const result = await executeRun(deps(model), await updateFromBase(userId, chatId));

		expect(result).toMatchObject({ status: "succeeded" });
		expect(model.doGenerateCalls).toHaveLength(0);
		expect((await remote.git(`log -1 --format=%P ${branch}`)).stdout.trim().split(" ")).toHaveLength(2);
		expect((await listMessages(db, userId, chatId)).at(-1)?.content).toContain("no conflicts");
	});

	it.each([
		["resolves them", "both\n", "succeeded", "both\n"],
		["leaves markers behind", "<<<<<<< HEAD\nmine\n", "failed", "mine\n"],
	])("gives conflicts to the agent, which %s", async (_how, resolution, status, onBranch) => {
		const file = `shared-${randomBytes(3).toString("hex")}.txt`;
		const { userId, chatId, runId, branch } = await setup();
		await executeRun(deps(writes(file, "mine\n")), runId);
		await moveMain(file, "theirs");
		const model = rewrites(file, resolution);

		const result = await executeRun(deps(model), await updateFromBase(userId, chatId));

		expect(result).toMatchObject({ status });
		expect(systemPrompt(model)).toContain(file);
		expect((await remote.git(`show ${branch}:${file}`)).stdout).toBe(onBranch);
	});

	it("closes the issue the chat was started from in its pull request", async () => {
		const { chatId, runId } = await setup();
		await db.update(chat).set({ issueNumber: 7 }).where(eq(chat.id, chatId));
		const bodies: string[] = [];
		const model = new MockLanguageModelV4({
			doGenerate: [toolCalls({ name: "write", input: { path: "fix.txt", content: "x\n" } }), answer("Fixed.")],
		});

		await executeRun(
			deps(model, {
				openPullRequest: async (input) => {
					bodies.push(input.body);
					return { number: 3, url: "https://github.com/acme/app/pull/3" };
				},
			}),
			runId,
		);

		expect(bodies[0]).toContain("Closes #7");
		expect(bodies[0]).toContain("fix.txt");
	});

	it("only reads and proposes in a planning run, and pushes nothing", async () => {
		const { userId, chatId, runId, branch } = await setup({ installCommand: "echo x > setup.txt" });
		await db.update(runTable).set({ planOnly: true }).where(eq(runTable.id, runId));
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "write", input: { path: "sneaky.txt", content: "x\n" } }),
				answer("Plan: edit README.md."),
			],
		});

		const result = await executeRun(deps(model), runId);

		expect(result).toMatchObject({ status: "succeeded" });
		expect(model.doGenerateCalls[0]?.tools?.map((tool) => tool.name).sort()).toEqual(["ask_user", "glob", "grep", "list", "read", "task", "update_context", "write_plan"]);
		expect((await remote.git(`rev-parse --verify ${branch}`)).exitCode).not.toBe(0);
		expect((await listMessages(db, userId, chatId)).at(-1)?.content).toBe("Plan: edit README.md.");
		expect((await getChatForUser(db, userId, chatId))?.workingBranch).toBeNull();
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.changedFiles).toEqual([]);
	});

	it("puts a run back in the queue when there is no room for its sandbox", async () => {
		const { userId, chatId, runId } = await setup();
		const full: SandboxDriver = {
			name: "full",
			create: async () => {
				throw new SandboxCapacityError("Total memory limit exceeded");
			},
		};
		const model = new MockLanguageModelV4({ doGenerate: [answer("unused")] });

		const result = await executeRun(deps(model, { driver: full }), runId);

		expect(result).toEqual({ claimed: false, reason: "no_capacity" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row).toMatchObject({ status: "queued", startedAt: null, error: null });
		// A newer run of the same user waits behind it, even though nothing else is running.
		const projectId = (await getChatForUser(db, userId, chatId))?.projectId ?? "";
		const newer = await createChat(db, { userId, projectId, baseBranch: "main", model: "deepseek-v4-pro", content: "Next" });
		if (!newer.ok) throw new Error(newer.reason);
		expect(await claimRun(db, newer.runId)).toEqual({ ok: false, reason: "waiting_turn" });
		expect(await claimRun(db, runId)).toMatchObject({ ok: true, run: { attempt: 1 } });
	});

	it("runs the tests when asked, records the result, and does not change the run's status", async () => {
		const { userId, chatId, runId } = await setup({
			testCommand: "echo ok-$API_KEY; echo bad >&2; exit 2",
			verify: true,
			env: { API_KEY: "s3cr3t-key-value" },
		});
		const model = new MockLanguageModelV4({ doGenerate: async () => answer("Done.") });

		const result = await executeRun(deps(model), runId);

		expect(result).toEqual({ claimed: true, status: "succeeded", stopReason: "completed" });
		const [row] = await listRuns(db, userId, chatId);
		expect(row?.verification).toMatchObject({ command: expect.stringContaining("exit 2"), exitCode: 2, timedOut: false });
		expect(row?.verification?.output).toContain("bad");
		expect(row?.verification?.output).not.toContain("s3cr3t-key-value");
	});

	it("runs the tests after every run that can change things, and none when the project has no test command", async () => {
		const withTests = await setup({ testCommand: "echo ran > ran.txt" });
		const noCommand = await setup({});
		const model = () => new MockLanguageModelV4({ doGenerate: async () => answer("Done.") });

		await executeRun(deps(model()), withTests.runId);
		await executeRun(deps(model()), noCommand.runId);

		const [ran] = await listRuns(db, withTests.userId, withTests.chatId);
		expect(ran?.verification).toMatchObject({ command: "echo ran > ran.txt", exitCode: 0 });
		expect((await listRuns(db, noCommand.userId, noCommand.chatId))[0]?.verification).toBeNull();
	});

	it("stops the tests when the user asks to stop", async () => {
		const { userId, chatId, runId } = await setup({ testCommand: "sleep 60", verify: true });
		const model = new MockLanguageModelV4({ doGenerate: async () => answer("Done.") });
		setTimeout(() => void requestStop(db, userId, runId), 1500);

		const started = Date.now();
		await executeRun(deps(model, { stopPollMs: 100 }), runId);

		expect(Date.now() - started).toBeLessThan(20_000);
		expect((await listRuns(db, userId, chatId))[0]?.verification).toBeNull();
	});

	it("opens one PR for the chat after the work is saved, and not again for later messages", async () => {
		const { userId, chatId, runId, branch } = await setup({
			message: "Add a notes file\nwith some detail",
			testCommand: "exit 0",
			verify: true,
		});
		const requests: PullRequestInput[] = [];
		const openPullRequest: RunnerDeps["openPullRequest"] = async (input) => {
			requests.push(input);
			return { number: 9, url: "https://github.com/o/r/pull/9" };
		};
		const model = new MockLanguageModelV4({
			doGenerate: [
				toolCalls({ name: "write", input: { path: "notes.md", content: "hi\n" } }),
				answer("I added notes.md."),
			],
		});

		await executeRun(deps(model, { openPullRequest }), runId);

		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({ head: branch, base: "main", title: "Add a notes file" });
		expect(requests[0]?.body).toContain("I added notes.md.");
		expect(requests[0]?.body).toContain("`notes.md` (added)");
		expect(requests[0]?.body).toContain("Passed");
		const [row] = await db.select().from(chat).where(eq(chat.id, chatId));
		expect(row).toMatchObject({ pullRequestNumber: 9, pullRequestUrl: "https://github.com/o/r/pull/9" });

		const next = await followUp(userId, chatId, "One more thing");
		await executeRun(deps(new MockLanguageModelV4({ doGenerate: async () => answer("Done.") }), { openPullRequest }), next.runId);
		expect(requests).toHaveLength(1);
	});

	it("keeps the run succeeded when the PR cannot be opened, and records why", async () => {
		const { userId, chatId, runId } = await setup();
		const model = new MockLanguageModelV4({ doGenerate: async () => answer("Done.") });

		const result = await executeRun(
			deps(model, {
				openPullRequest: async () => {
					throw new Error("Resource not accessible by integration");
				},
			}),
			runId,
		);

		expect(result).toMatchObject({ claimed: true, status: "succeeded" });
		const [row] = await db.select().from(chat).where(eq(chat.id, chatId));
		expect(row?.pullRequestNumber).toBeNull();
		expect(row?.pullRequestError).toContain("not accessible");
		expect((await listRuns(db, userId, chatId))[0]?.status).toBe("succeeded");
	});

	it("opens no PR when there is nothing to propose", async () => {
		const { chatId, runId } = await setup();
		const model = new MockLanguageModelV4({ doGenerate: async () => answer("Nothing to change.") });

		await executeRun(deps(model, { openPullRequest: async () => null }), runId);

		const [row] = await db.select().from(chat).where(eq(chat.id, chatId));
		expect(row).toMatchObject({ pullRequestNumber: null, pullRequestError: null });
	});

	it("stops a run that is still installing dependencies", async () => {
		const { userId, runId } = await setup({ installCommand: "sleep 60" });
		const model = new MockLanguageModelV4({ doGenerate: async () => answer("unused") });
		setTimeout(() => void requestStop(db, userId, runId), 700);

		const started = Date.now();
		const result = await executeRun(deps(model, { stopPollMs: 100 }), runId);

		expect(Date.now() - started).toBeLessThan(15_000);
		expect(result).toMatchObject({ claimed: true, status: "cancelled" });
	});
});
