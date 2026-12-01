ALTER TABLE "message" ADD COLUMN "steered_run_id" uuid;--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "steered_step" integer;--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "steer" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_steered_run_id_run_id_fk" FOREIGN KEY ("steered_run_id") REFERENCES "public"."run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_steered_run_idx" ON "message" USING btree ("steered_run_id");