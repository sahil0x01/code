CREATE TABLE "browser_command" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone,
	CONSTRAINT "browser_command_kind_check" CHECK ("browser_command"."kind" in ('click', 'type', 'key', 'scroll')),
	CONSTRAINT "browser_command_status_check" CHECK ("browser_command"."status" in ('queued', 'claimed', 'applied', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "browser_session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'starting' NOT NULL,
	"controller" text DEFAULT 'agent' NOT NULL,
	"url" text,
	"frame_key" text,
	"frame_seq" integer DEFAULT 0 NOT NULL,
	"frame_at" timestamp with time zone,
	"viewer_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "browser_session_status_check" CHECK ("browser_session"."status" in ('starting', 'live', 'closed', 'failed')),
	CONSTRAINT "browser_session_controller_check" CHECK ("browser_session"."controller" in ('agent', 'user'))
);
--> statement-breakpoint
ALTER TABLE "browser_command" ADD CONSTRAINT "browser_command_session_id_browser_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."browser_session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_command" ADD CONSTRAINT "browser_command_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_session" ADD CONSTRAINT "browser_session_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_session" ADD CONSTRAINT "browser_session_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_session" ADD CONSTRAINT "browser_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "browser_command_queue_idx" ON "browser_command" USING btree ("session_id","status","created_at");--> statement-breakpoint
CREATE INDEX "browser_session_chat_idx" ON "browser_session" USING btree ("chat_id","created_at");--> statement-breakpoint
CREATE INDEX "browser_session_run_idx" ON "browser_session" USING btree ("run_id");