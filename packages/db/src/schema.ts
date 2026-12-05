import { sql } from "drizzle-orm";
import {
	bigint,
	boolean,
	check,
	customType,
	date,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	type AnyPgColumn,
	unique,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";
import type { ConnectionModel, ProviderId } from "@prefill/models/providers";

export const waitlist = pgTable("waitlist", {
	id: uuid("id").primaryKey().defaultRandom(),
	email: text("email").notNull().unique(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

/** Who may sign in: a GitHub account, or a verified GitHub email. */
export const invite = pgTable(
	"invite",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		githubId: bigint("github_id", { mode: "number" }).unique(),
		githubLogin: text("github_login"),
		email: text("email").unique(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		revokedAt: timestamp("revoked_at", { withTimezone: true }),
	},
	(t) => [check("invite_target_check", sql`${t.githubId} is not null or ${t.email} is not null`)],
);

export const user = pgTable("user", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: boolean("email_verified").notNull().default(false),
	image: text("image"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

export const session = pgTable("session", {
	id: text("id").primaryKey(),
	token: text("token").notNull().unique(),
	expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
	ipAddress: text("ip_address"),
	userAgent: text("user_agent"),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

export const account = pgTable("account", {
	id: text("id").primaryKey(),
	accountId: text("account_id").notNull(),
	providerId: text("provider_id").notNull(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	accessToken: text("access_token"),
	refreshToken: text("refresh_token"),
	idToken: text("id_token"),
	accessTokenExpiresAt: timestamp("access_token_expires_at", {
		withTimezone: true,
	}),
	refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
		withTimezone: true,
	}),
	scope: text("scope"),
	password: text("password"),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

export const verification = pgTable("verification", {
	id: text("id").primaryKey(),
	identifier: text("identifier").notNull(),
	value: text("value").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

export const rateLimit = pgTable("rate_limit", {
	id: text("id").primaryKey(),
	key: text("key").notNull().unique(),
	count: integer("count").notNull(),
	lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const userPreference = pgTable("user_preference", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	notifyRunFinished: boolean("notify_run_finished").notNull().default(true),
	notifyRunFailed: boolean("notify_run_failed").notNull().default(true),
	// Which models the user runs: ours, paid with credits, or theirs, with their own keys. Never both.
	modelSource: text("model_source").$type<ModelSource>().notNull().default("credits"),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

export const modelSources = ["credits", "own"] as const;
export type ModelSource = (typeof modelSources)[number];

/**
 * A user's own API key for one provider (and, for an OpenAI-compatible one, one address). Every
 * model the key can use is offered in the chat, so a key is saved once, not once per model.
 */
export const modelConnection = pgTable(
	"model_connection",
	{
		id: uuid("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		provider: text("provider").$type<ProviderId>().notNull(),
		label: text("label").notNull(),
		baseUrl: text("base_url"),
		// Encrypted with the id, user, provider and address as context (see @prefill/secrets).
		keyEncrypted: text("key_encrypted").notNull(),
		keyLast4: text("key_last4").notNull(),
		// The chat models the key listed, with catalog details, as of `modelsLoadedAt`.
		models: jsonb("models").$type<ConnectionModel[]>().notNull().default([]),
		modelsLoadedAt: timestamp("models_loaded_at", { withTimezone: true }).notNull().defaultNow(),
		// The most tokens one run may use. Null for the server's limit.
		maxRunTokens: integer("max_run_tokens"),
		// The user's word that models at their own address can look at images.
		readsImages: boolean("reads_images").notNull().default(false),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		testedAt: timestamp("tested_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		index("model_connection_user_idx").on(t.userId),
		unique("model_connection_user_label_unique").on(t.userId, t.label),
	],
);

export const installation = pgTable("installation", {
	id: bigint("id", { mode: "number" }).primaryKey(),
	userId: text("user_id")
		.notNull()
		.references(() => user.id, { onDelete: "cascade" }),
	accountId: bigint("account_id", { mode: "number" }).notNull(),
	accountLogin: text("account_login").notNull(),
	accountType: text("account_type").$type<"User" | "Organization">().notNull(),
	repositorySelection: text("repository_selection")
		.$type<"all" | "selected">()
		.notNull(),
	permissions: jsonb("permissions")
		.$type<Record<string, string>>()
		.notNull()
		.default({}),
	suspendedAt: timestamp("suspended_at", { withTimezone: true }),
	createdAt: timestamp("created_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.notNull()
		.defaultNow(),
});

export const project = pgTable(
	"project",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		installationId: bigint("installation_id", { mode: "number" }).references(
			() => installation.id,
			{ onDelete: "set null" },
		),
		githubRepoId: bigint("github_repo_id", { mode: "number" }).notNull(),
		fullName: text("full_name").notNull(),
		defaultBranch: text("default_branch").notNull(),
		isPrivate: boolean("is_private").notNull(),
		installCommand: text("install_command"),
		testCommand: text("test_command"),
		// How to run the app for a verification recording, and the port it listens on.
		startCommand: text("start_command"),
		appPort: integer("app_port"),
		// Whether the agent may search the web and read pages while working on this project.
		webAccess: boolean("web_access").notNull().default(true),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [
		unique("project_user_repo_unique").on(t.userId, t.githubRepoId),
		index("project_installation_idx").on(t.installationId),
	],
);

export const projectEnvVar = pgTable(
	"project_env_var",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		valueEncrypted: text("value_encrypted").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [
		unique("project_env_var_project_name_unique").on(t.projectId, t.name),
	],
);

/** A file of an added skill. `content` is base64, so any file survives the round trip. */
export type SkillFile = { path: string; content: string };

/**
 * A skill added to a project from a GitHub repository (usually found on skills.sh). Saved as
 * a copy at one commit, so the repository cannot change what runs are told until it is updated.
 */
export const projectSkill = pgTable(
	"project_skill",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		description: text("description").notNull(),
		// Where it came from: "owner/repo", the skill's folder in it ("" for the root) and the
		// branch or tag asked for (null for the default branch).
		repo: text("repo").notNull(),
		path: text("path").notNull(),
		ref: text("ref"),
		commitSha: text("commit_sha").notNull(),
		files: jsonb("files").$type<SkillFile[]>().notNull(),
		bytes: integer("bytes").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [unique("project_skill_project_name_unique").on(t.projectId, t.name)],
);

/**
 * The project's shared notes: what it is, how it is built, where work stands and what is
 * planned. Every chat's agent reads it at the start and updates it as it learns. The user
 * can edit it on the project page. One document per project, so `version` guards edits
 * made at the same time from two places.
 */
export const projectContext = pgTable("project_context", {
	projectId: uuid("project_id")
		.primaryKey()
		.references(() => project.id, { onDelete: "cascade" }),
	content: text("content").notNull().default(""),
	version: integer("version").notNull().default(1),
	// Who wrote it last: "user" or "agent".
	updatedBy: text("updated_by").notNull().default("user"),
	updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const chat = pgTable(
	"chat",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		// The agent's working plan for this chat: what was asked, decisions, steps and what is done.
		plan: text("plan").notNull().default(""),
		planUpdatedAt: timestamp("plan_updated_at", { withTimezone: true }),
		baseBranch: text("base_branch").notNull(),
		workingBranch: text("working_branch"),
		// The GitHub issue the chat was started from. Its pull request closes it.
		issueNumber: integer("issue_number"),
		pullRequestNumber: integer("pull_request_number"),
		pullRequestUrl: text("pull_request_url"),
		// Why the last attempt to open the PR failed, shown to the user.
		pullRequestError: text("pull_request_error"),
		// When the first PR for the chat was opened, and when it was first seen to be merged.
		pullRequestOpenedAt: timestamp("pull_request_opened_at", { withTimezone: true }),
		pullRequestMergedAt: timestamp("pull_request_merged_at", { withTimezone: true }),
		// The merged PR's size as GitHub reported it, so it may include commits people added.
		pullRequestAdditions: integer("pull_request_additions"),
		pullRequestDeletions: integer("pull_request_deletions"),
		// Runs that finished after this are unread.
		seenAt: timestamp("seen_at", { withTimezone: true }),
		// The chat needs review again once a run finishes after this.
		doneAt: timestamp("done_at", { withTimezone: true }),
		// Set from a Merge click until the pull request is merged or the merge gives up.
		mergeSince: timestamp("merge_since", { withTimezone: true }),
		// The commit the user approved, the only one that is merged.
		mergeSha: text("merge_sha"),
		// The commit GitHub was asked to bring up to date with the base branch.
		mergeUpdatedFrom: text("merge_updated_from"),
		mergeFixes: integer("merge_fixes").notNull().default(0),
		// The latest fix run of this merge, and the commit it was asked to fix.
		mergeRunId: uuid("merge_run_id"),
		mergeFixHead: text("merge_fix_head"),
		mergeCheckedAt: timestamp("merge_checked_at", { withTimezone: true }),
		// Why the merge stopped, shown to the user.
		mergeNote: text("merge_note"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [index("chat_project_updated_idx").on(t.projectId, t.updatedAt)],
);

export const message = pgTable(
	"message",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		chatId: uuid("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		role: text("role").$type<"user" | "assistant">().notNull(),
		content: text("content").notNull(),
		// The run that wrote an assistant message. Null for the user's messages.
		runId: uuid("run_id").references((): AnyPgColumn => run.id, {
			onDelete: "set null",
		}),
		// A message the user sent while a run was working, which that run read between its steps.
		steeredRunId: uuid("steered_run_id").references((): AnyPgColumn => run.id, {
			onDelete: "set null",
		}),
		// How many steps of that run were done when it read the message.
		steeredStep: integer("steered_step"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [
		index("message_chat_created_idx").on(t.chatId, t.createdAt),
		index("message_steered_run_idx").on(t.steeredRunId),
		check("message_role_check", sql`${t.role} in ('user', 'assistant')`),
	],
);

const bytes = customType<{ data: Buffer }>({ dataType: () => "bytea" });

/** A file sent with a message. It goes when its message or chat does. */
export const attachment = pgTable(
	"attachment",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		messageId: uuid("message_id")
			.notNull()
			.references(() => message.id, { onDelete: "cascade" }),
		position: integer("position").notNull(),
		name: text("name").notNull(),
		mediaType: text("media_type").notNull(),
		size: integer("size").notNull(),
		data: bytes("data").notNull(),
	},
	(t) => [unique("attachment_message_position_unique").on(t.messageId, t.position)],
);

export const runStopReasons = [
	"completed",
	"step-limit",
	"token-budget",
	"cost-limit",
	"timeout",
	"aborted",
	"error",
] as const;

export type RunStopReason = (typeof runStopReasons)[number];

export type RunVerification = {
	command: string;
	exitCode: number;
	timedOut: boolean;
	durationMs: number;
	/** The end of the output, with secrets removed. */
	output: string;
};

/**
 * A run's thinking choice: one of Prefill's four levels (off, low, high, max) for its own models,
 * or a value as a user's own model names it (such as "medium" or "xhigh").
 */
export type ReasoningLevel = string;

/** What the model is writing right now, for the step that has not finished yet. */
export type RunLive = {
	stepIndex: number;
	reasoning: string;
	text: string;
	/** The tool whose call the model is writing. */
	tool: string | null;
	/** The end of what a command prints while it runs. */
	output?: string;
};

export type RunRecording =
	| {
			status: "recorded";
			/** Where the video is in object storage. */
			key: string;
			/** The web app in use, or a page of what was run, changed and read. */
			kind?: "web" | "page";
			screenshots?: { key: string; label: string }[];
			passed: boolean;
			error: string | null;
			durationMs: number;
			bytes: number;
	  }
	| { status: "skipped"; message: string; detail: string };

export type ChangedFile = {
	path: string;
	status: "added" | "modified" | "deleted" | "renamed";
};

export const run = pgTable(
	"run",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		chatId: uuid("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		messageId: uuid("message_id")
			.notNull()
			.references(() => message.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		model: text("model").notNull(),
		// The name to show for a user's own model, kept after the model is removed.
		modelLabel: text("model_label"),
		status: text("status")
			.$type<"queued" | "running" | "succeeded" | "failed" | "cancelled">()
			.notNull()
			.default("queued"),
		startedAt: timestamp("started_at", { withTimezone: true }),
		finishedAt: timestamp("finished_at", { withTimezone: true }),
		stopReason: text("stop_reason").$type<RunStopReason>(),
		error: text("error"),
		changedFiles: jsonb("changed_files")
			.$type<ChangedFile[]>()
			.notNull()
			.default([]),
		stopRequestedAt: timestamp("stop_requested_at", { withTimezone: true }),
		reasoning: text("reasoning").$type<ReasoningLevel>().notNull().default("high"),
		cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
		reasoningTokens: integer("reasoning_tokens").notNull().default(0),
		verify: boolean("verify").notNull().default(false),
		verification: jsonb("verification").$type<RunVerification>(),
		// Merge the latest base branch into the chat's branch before answering.
		updateBase: boolean("update_base").notNull().default(false),
		// The agent only reads and proposes; nothing is changed or pushed.
		planOnly: boolean("plan_only").notNull().default(false),
		// Sent while another run was working: that run reads it between steps if it can.
		// When it cannot, this run starts after it like any follow-up.
		steer: boolean("steer").notNull().default(false),
		recording: jsonb("recording").$type<RunRecording>(),
		heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
		// Set while the run waits for room to start. Cleared once it has a sandbox.
		waitingSince: timestamp("waiting_since", { withTimezone: true }),
		live: jsonb("live").$type<RunLive>(),
		attempts: integer("attempts").notNull().default(0),
		inputTokens: integer("input_tokens").notNull().default(0),
		outputTokens: integer("output_tokens").notNull().default(0),
		// Estimates from list prices, in millionths of a dollar.
		modelCost: integer("model_cost").notNull().default(0),
		sandboxCost: integer("sandbox_cost").notNull().default(0),
		// Web searches and pages read, at the provider's list price, in millionths of a dollar.
		webCost: integer("web_cost").notNull().default(0),
		// How long sandboxes ran for this run, which is what runtime credits are charged on.
		sandboxMs: bigint("sandbox_ms", { mode: "number" }).notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [
		index("run_chat_created_idx").on(t.chatId, t.createdAt),
		index("run_user_status_idx").on(t.userId, t.status),
		uniqueIndex("run_one_running_per_chat")
			.on(t.chatId)
			.where(sql`${t.status} = 'running'`),
		check(
			"run_status_check",
			sql`${t.status} in ('queued', 'running', 'succeeded', 'failed', 'cancelled')`,
		),
		check(
			"run_stop_reason_check",
			sql`${t.stopReason} is null or ${t.stopReason} in (${sql.raw(runStopReasons.map((reason) => `'${reason}'`).join(", "))})`,
		),
	],
);

export type StepToolCall = { id: string; name: string; input: unknown };

export type StepToolResult = {
	id: string;
	name: string;
	output: string;
	isError: boolean;
};

export const runStep = pgTable(
	"run_step",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		runId: uuid("run_id")
			.notNull()
			.references(() => run.id, { onDelete: "cascade" }),
		stepIndex: integer("step_index").notNull(),
		finishReason: text("finish_reason").notNull(),
		text: text("text").notNull().default(""),
		reasoning: text("reasoning").notNull().default(""),
		toolCalls: jsonb("tool_calls")
			.$type<StepToolCall[]>()
			.notNull()
			.default([]),
		toolResults: jsonb("tool_results")
			.$type<StepToolResult[]>()
			.notNull()
			.default([]),
		inputTokens: integer("input_tokens").notNull().default(0),
		outputTokens: integer("output_tokens").notNull().default(0),
		cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
		reasoningTokens: integer("reasoning_tokens").notNull().default(0),
		cost: integer("cost").notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true })
			.notNull()
			.defaultNow(),
	},
	(t) => [unique("run_step_run_index_unique").on(t.runId, t.stepIndex)],
);

export type RunQuestionOption = {
	label: string;
	description?: string;
	recommended?: boolean;
};

/** One decision the agent asked the user to make while a run waits. */
export type RunQuestion = {
	/** A short label such as "Auth" or "Scope". */
	header: string;
	question: string;
	options: RunQuestionOption[];
	multiSelect?: boolean;
};

export type RunQuestionAnswer = {
	header: string;
	selected: string[];
	custom: string | null;
	skipped: boolean;
};

export const runQuestionStatuses = ["pending", "answered", "expired", "cancelled"] as const;
export type RunQuestionStatus = (typeof runQuestionStatuses)[number];

export const browserSessionStatuses = ["starting", "live", "closed", "failed"] as const;
export type BrowserSessionStatus = (typeof browserSessionStatuses)[number];
export type BrowserController = "agent" | "user";

export const browserCommandKinds = ["click", "type", "key", "scroll"] as const;
export type BrowserCommandKind = (typeof browserCommandKinds)[number];

export type BrowserCommandPayload = {
	x?: number;
	y?: number;
	text?: string;
	key?: string;
	dy?: number;
};

export const browserCommandStatuses = ["queued", "claimed", "applied", "failed"] as const;
export type BrowserCommandStatus = (typeof browserCommandStatuses)[number];

/** The live browser a run opened: one page the agent and the user share. */
export const browserSession = pgTable(
	"browser_session",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		chatId: uuid("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		runId: uuid("run_id")
			.notNull()
			.references(() => run.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		status: text("status").$type<BrowserSessionStatus>().notNull().default("starting"),
		controller: text("controller").$type<BrowserController>().notNull().default("agent"),
		url: text("url"),
		/** The latest frame in R2, refreshed while someone is watching. */
		frameKey: text("frame_key"),
		frameSeq: integer("frame_seq").notNull().default(0),
		frameAt: timestamp("frame_at", { withTimezone: true }),
		/** Last time the pane asked for a frame; frames stop when nobody watches. */
		viewerAt: timestamp("viewer_at", { withTimezone: true }),
		error: text("error"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
		endedAt: timestamp("ended_at", { withTimezone: true }),
	},
	(t) => [
		index("browser_session_chat_idx").on(t.chatId, t.createdAt),
		index("browser_session_run_idx").on(t.runId),
		check(
			"browser_session_status_check",
			sql`${t.status} in (${sql.raw(browserSessionStatuses.map((status) => `'${status}'`).join(", "))})`,
		),
		check("browser_session_controller_check", sql`${t.controller} in ('agent', 'user')`),
	],
);

/** Input the user sends to the live browser. The run's worker applies it. */
export const browserCommand = pgTable(
	"browser_command",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		sessionId: uuid("session_id")
			.notNull()
			.references(() => browserSession.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind").$type<BrowserCommandKind>().notNull(),
		payload: jsonb("payload").$type<BrowserCommandPayload>().notNull().default({}),
		status: text("status").$type<BrowserCommandStatus>().notNull().default("queued"),
		error: text("error"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		appliedAt: timestamp("applied_at", { withTimezone: true }),
	},
	(t) => [
		index("browser_command_queue_idx").on(t.sessionId, t.status, t.createdAt),
		check(
			"browser_command_kind_check",
			sql`${t.kind} in (${sql.raw(browserCommandKinds.map((kind) => `'${kind}'`).join(", "))})`,
		),
		check(
			"browser_command_status_check",
			sql`${t.status} in (${sql.raw(browserCommandStatuses.map((status) => `'${status}'`).join(", "))})`,
		),
	],
);

/**
 * A batch of questions the agent asked mid-run. The tool call waits until the row is
 * answered, expires, or the run ends, then continues with the same run.
 */
export const runQuestion = pgTable(
	"run_question",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		runId: uuid("run_id")
			.notNull()
			.references(() => run.id, { onDelete: "cascade" }),
		chatId: uuid("chat_id")
			.notNull()
			.references(() => chat.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		attempt: integer("attempt").notNull(),
		toolCallId: text("tool_call_id").notNull(),
		status: text("status").$type<RunQuestionStatus>().notNull().default("pending"),
		questions: jsonb("questions").$type<RunQuestion[]>().notNull(),
		answers: jsonb("answers").$type<RunQuestionAnswer[]>(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
		answeredAt: timestamp("answered_at", { withTimezone: true }),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
	},
	(t) => [
		uniqueIndex("run_question_call_unique").on(t.runId, t.toolCallId),
		index("run_question_run_status_idx").on(t.runId, t.status),
		index("run_question_chat_idx").on(t.chatId),
		check(
			"run_question_status_check",
			sql`${t.status} in (${sql.raw(runQuestionStatuses.map((status) => `'${status}'`).join(", "))})`,
		),
	],
);

/**
 * Videos waiting to be removed from storage. A database trigger on `run` adds a row whenever
 * a recording stops being referenced, including through a cascade, so no code path can forget.
 */
export const recordingDeletion = pgTable("recording_deletion", {
	key: text("key").primaryKey(),
	attempts: integer("attempts").notNull().default(0),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

const count = (name: string) => integer(name).notNull().default(0);
const total = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);

/**
 * What happened on each day (UTC), for public numbers. Rows hold only totals, and days older
 * than a few are never recomputed, so deleting an account does not lower past numbers.
 */
export const dailyStats = pgTable("daily_stats", {
	day: date("day", { mode: "string" }).primaryKey(),
	usersJoined: count("users_joined"),
	activeUsers: count("active_users"),
	projectsConnected: count("projects_connected"),
	chatsStarted: count("chats_started"),
	runsStarted: count("runs_started"),
	runsSucceeded: count("runs_succeeded"),
	runsFailed: count("runs_failed"),
	runsCancelled: count("runs_cancelled"),
	// Time the agent spent on finished runs.
	agentSeconds: total("agent_seconds"),
	steps: count("steps"),
	toolCalls: count("tool_calls"),
	// Files a succeeded run changed. A file changed by two runs counts twice.
	fileEdits: count("file_edits"),
	inputTokens: total("input_tokens"),
	outputTokens: total("output_tokens"),
	cachedInputTokens: total("cached_input_tokens"),
	// Estimates from list prices, in millionths of a dollar.
	modelCost: total("model_cost"),
	sandboxCost: total("sandbox_cost"),
	webCost: total("web_cost"),
	// Finished runs whose test command ran, and those where it passed.
	runsVerified: count("runs_verified"),
	runsVerifiedPassed: count("runs_verified_passed"),
	pullRequestsOpened: count("pull_requests_opened"),
	pullRequestsMerged: count("pull_requests_merged"),
	linesAdded: total("lines_added"),
	linesRemoved: total("lines_removed"),
	updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const creditKinds = ["free", "grant", "run"] as const;
export type CreditKind = (typeof creditKinds)[number];

/** Every change to a balance, in millionths of a dollar. A balance is the sum of its rows. */
export const creditEntry = pgTable(
	"credit_entry",
	{
		id: uuid("id").primaryKey().defaultRandom(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		amount: bigint("amount", { mode: "number" }).notNull(),
		kind: text("kind").$type<CreditKind>().notNull(),
		runId: uuid("run_id")
			.unique()
			.references(() => run.id, { onDelete: "set null" }),
		note: text("note"),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [
		index("credit_entry_user_idx").on(t.userId),
		check("credit_entry_kind_check", sql`${t.kind} in ('free', 'grant', 'run')`),
	],
);

/** GitHub accounts that already got free credits, kept after the account is deleted. */
export const freeCreditClaim = pgTable("free_credit_claim", {
	githubId: bigint("github_id", { mode: "number" }).primaryKey(),
	createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Monthly free credit top-ups, one per GitHub account per month (UTC). Kept after the account
 * is deleted, so signing up again in the same month gives nothing more.
 */
export const freeCreditTopUp = pgTable(
	"free_credit_top_up",
	{
		githubId: bigint("github_id", { mode: "number" }).notNull(),
		month: date("month").notNull(),
		createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [primaryKey({ columns: [t.githubId, t.month] })],
);
