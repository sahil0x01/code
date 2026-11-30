ALTER TABLE "daily_stats" ADD COLUMN "web_cost" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "web_access" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "web_cost" integer DEFAULT 0 NOT NULL;