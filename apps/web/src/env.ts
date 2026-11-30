import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
	server: {
		DATABASE_URL: z.url(),
		BETTER_AUTH_SECRET: z.string().min(32),
		GITHUB_CLIENT_ID: z.string().min(1),
		GITHUB_CLIENT_SECRET: z.string().min(1),
		GITHUB_APP_ID: z.string().min(1),
		GITHUB_APP_SLUG: z.string().min(1),
		GITHUB_APP_WEBHOOK_SECRET: z.string().min(16),
		GITHUB_APP_PRIVATE_KEY_BASE64: z.string().min(1),
		ENV_ENCRYPTION_KEY: z
			.string()
			.refine(
				(value) => Buffer.from(value, "base64").length === 32,
				"Must be 32 bytes, base64 encoded",
			),
		// GitHub account ids (numbers) that may sign in without an invite and open the admin page.
		ADMIN_GITHUB_IDS: z.string().optional(),
		// Only invited GitHub accounts may sign in. Self-hosters may turn it off.
		INVITE_ONLY: z.stringbool().default(true),
		// For people who sign up without an invite: how many accounts get free credits each month,
		// and how old their GitHub account must be.
		FREE_CREDITS_PER_MONTH: z.coerce.number().int().min(0).default(50),
		FREE_CREDITS_MIN_ACCOUNT_DAYS: z.coerce.number().int().min(0).default(30),
		// For self-hosting: lets users add a model server on your own network.
		ALLOW_PRIVATE_MODEL_URLS: z.stringbool().default(false),
		// Screen recordings can be watched only when all four are set.
		R2_ACCOUNT_ID: z.string().min(1).optional(),
		R2_BUCKET: z.string().min(1).optional(),
		R2_ACCESS_KEY_ID: z.string().min(1).optional(),
		R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
	},
	client: {
		NEXT_PUBLIC_APP_URL: z.url(),
	},
	runtimeEnv: {
		DATABASE_URL: process.env.DATABASE_URL,
		NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
		BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
		GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID,
		GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET,
		GITHUB_APP_ID: process.env.GITHUB_APP_ID,
		GITHUB_APP_SLUG: process.env.GITHUB_APP_SLUG,
		GITHUB_APP_WEBHOOK_SECRET: process.env.GITHUB_APP_WEBHOOK_SECRET,
		GITHUB_APP_PRIVATE_KEY_BASE64: process.env.GITHUB_APP_PRIVATE_KEY_BASE64,
		ENV_ENCRYPTION_KEY: process.env.ENV_ENCRYPTION_KEY,
		ALLOW_PRIVATE_MODEL_URLS: process.env.ALLOW_PRIVATE_MODEL_URLS,
		ADMIN_GITHUB_IDS: process.env.ADMIN_GITHUB_IDS,
		INVITE_ONLY: process.env.INVITE_ONLY,
		FREE_CREDITS_PER_MONTH: process.env.FREE_CREDITS_PER_MONTH,
		FREE_CREDITS_MIN_ACCOUNT_DAYS: process.env.FREE_CREDITS_MIN_ACCOUNT_DAYS,
		R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
		R2_BUCKET: process.env.R2_BUCKET,
		R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
		R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
	},
	emptyStringAsUndefined: true,
	skipValidation: !!process.env.SKIP_ENV_VALIDATION,
});
