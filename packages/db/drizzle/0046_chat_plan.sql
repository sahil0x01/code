ALTER TABLE "chat" ADD COLUMN "plan" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN "plan_updated_at" timestamp with time zone;