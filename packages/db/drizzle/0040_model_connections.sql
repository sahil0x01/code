CREATE TABLE "model_connection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"label" text NOT NULL,
	"base_url" text,
	"key_encrypted" text NOT NULL,
	"key_last4" text NOT NULL,
	"models" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"models_loaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"max_run_tokens" integer,
	"reads_images" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_connection_user_label_unique" UNIQUE("user_id","label")
);
--> statement-breakpoint
ALTER TABLE "model_connection" ADD CONSTRAINT "model_connection_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "model_connection_user_idx" ON "model_connection" USING btree ("user_id");