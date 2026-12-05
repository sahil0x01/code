CREATE TABLE "run_question" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"tool_call_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"questions" jsonb NOT NULL,
	"answers" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "run_question_status_check" CHECK ("run_question"."status" in ('pending', 'answered', 'expired', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "run_question" ADD CONSTRAINT "run_question_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_question" ADD CONSTRAINT "run_question_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_question" ADD CONSTRAINT "run_question_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "run_question_call_unique" ON "run_question" USING btree ("run_id","tool_call_id");--> statement-breakpoint
CREATE INDEX "run_question_run_status_idx" ON "run_question" USING btree ("run_id","status");--> statement-breakpoint
CREATE INDEX "run_question_chat_idx" ON "run_question" USING btree ("chat_id");