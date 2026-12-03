import { z } from "zod";

const schema = z.object({
	DATABASE_URL: z.url(),
	GITHUB_APP_ID: z.string().min(1),
	GITHUB_APP_PRIVATE_KEY_BASE64: z.string().min(1),
	ENV_ENCRYPTION_KEY: z.string().min(1),
	VENICE_API_KEY: z.string().min(1),
	// The agent can search the web and read pages only when this is set.
	PARALLEL_API_KEY: z.string().min(1).optional(),
	RUN_AUTHOR_NAME: z.string().min(1).default("Prefill Code"),
	// .invalid is reserved, so this can never be mistaken for a real address.
	RUN_AUTHOR_EMAIL: z.string().min(1).default("code@prefill.invalid"),
	SANDBOX_DRIVER: z.enum(["docker", "daytona", "agent37"]).default("docker"),
	AGENT37_API_KEY: z.string().min(1).optional(),
	// Template names, when not the ones the build script gives this code's Dockerfiles.
	AGENT37_TEMPLATE: z.string().min(1).optional(),
	AGENT37_BROWSER_TEMPLATE: z.string().min(1).optional(),
	// "vm" can run Docker and costs 2.5 times "default"; see docs/agent37.md.
	AGENT37_INSTANCE_TYPE: z.enum(["default", "vm", "performance"]).default("vm"),
	DAYTONA_API_KEY: z.string().min(1).optional(),
	DAYTONA_SNAPSHOT: z.string().min(1).default("prefill-sandbox"),
	// "restricted" limits sandboxes to code hosts and package registries. The default for Docker.
	SANDBOX_NETWORK: z.enum(["open", "restricted"]).optional(),
	// More domains a restricted sandbox may reach, comma separated.
	SANDBOX_ALLOW_DOMAINS: z.string().optional(),
	// Error reports go to our own Bugsink when this is set (docs/error-tracking.md).
	SENTRY_DSN: z.preprocess((value) => (value === "" ? undefined : value), z.url().optional()),
	MAX_RUNNING_PER_USER: z.coerce.number().int().positive().default(5),
	// Runs this worker works on at once. Each mostly waits on the model and the sandbox.
	WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(10),
	RUN_MAX_DISK_MB: z.coerce.number().int().positive().default(9000),
	RUN_MAX_STEPS: z.coerce.number().int().positive().optional(),
	RUN_MAX_TOKENS: z.coerce.number().int().positive().optional(),
	// The most one run may spend on a user's own model, by estimate. On our models only credits limit it.
	RUN_MAX_COST_USD: z.coerce.number().positive().max(2000).default(5),
	// A running run that has not reported in for this long is taken to have crashed.
	RUN_STALE_SECONDS: z.coerce.number().int().min(30).default(90),
	// A run is given up after its worker died this many times.
	RUN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(3),
	// A chat model name (see models.ts) used when the chosen model keeps failing.
	FALLBACK_MODEL: z.string().min(1).optional(),
	// Screen recordings are on only when all four R2 values are set.
	R2_ACCOUNT_ID: z.string().optional(),
	R2_BUCKET: z.string().optional(),
	R2_ACCESS_KEY_ID: z.string().optional(),
	R2_SECRET_ACCESS_KEY: z.string().optional(),
	// For self-hosting: lets users add a model server on your own network.
	ALLOW_PRIVATE_MODEL_URLS: z.stringbool().default(false),
	// Where the web app lives, to link to it from pull requests.
	APP_URL: z.url().optional(),
});

export type WorkerEnv = z.infer<typeof schema>;

const checked = schema
	.refine((env) => env.SANDBOX_DRIVER !== "daytona" || env.DAYTONA_API_KEY, {
		path: ["DAYTONA_API_KEY"],
		message: "Required when SANDBOX_DRIVER is daytona",
	})
	.refine((env) => env.SANDBOX_DRIVER !== "agent37" || env.AGENT37_API_KEY, {
		path: ["AGENT37_API_KEY"],
		message: "Required when SANDBOX_DRIVER is agent37",
	});

export function loadEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
	const parsed = checked.safeParse(source);
	if (!parsed.success) {
		throw new Error(`Invalid worker environment:\n${z.prettifyError(parsed.error)}`);
	}
	return parsed.data;
}
