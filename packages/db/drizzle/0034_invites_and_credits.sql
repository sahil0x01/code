CREATE TABLE "credit_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"kind" text NOT NULL,
	"run_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_entry_run_id_unique" UNIQUE("run_id"),
	CONSTRAINT "credit_entry_kind_check" CHECK ("credit_entry"."kind" in ('free', 'grant', 'run'))
);
--> statement-breakpoint
CREATE TABLE "free_credit_claim" (
	"github_id" bigint PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invite" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"github_id" bigint,
	"github_login" text,
	"email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "invite_github_id_unique" UNIQUE("github_id"),
	CONSTRAINT "invite_email_unique" UNIQUE("email"),
	CONSTRAINT "invite_target_check" CHECK ("invite"."github_id" is not null or "invite"."email" is not null)
);
--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "sandbox_ms" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "credit_hold" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_entry" ADD CONSTRAINT "credit_entry_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entry" ADD CONSTRAINT "credit_entry_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_entry_user_idx" ON "credit_entry" USING btree ("user_id");--> statement-breakpoint
-- Runs from before credits existed are settled at nothing, so they never count against a balance.
INSERT INTO "credit_entry" ("user_id", "amount", "kind", "run_id", "note")
SELECT "user_id", 0, 'run', "id", 'Before credits' FROM "run" WHERE "status" IN ('succeeded', 'failed', 'cancelled');
