-- Each saved model becomes a connection with the same id. The key was encrypted with the id,
-- user, provider and address as context, so keeping all four keeps it readable. The model
-- passed a tool-calling check when it was saved, so it is listed as a tool model.
INSERT INTO "model_connection" ("id", "user_id", "provider", "label", "base_url", "key_encrypted", "key_last4", "models", "models_loaded_at", "max_run_tokens", "reads_images", "created_at", "tested_at")
SELECT "id", "user_id", "provider", "label", "base_url", "key_encrypted", "key_last4",
	jsonb_build_array(jsonb_build_object(
		'id', "model_id",
		'tools', true,
		'thinking', "thinking",
		'contextTokens', "context_tokens",
		'maxOutputTokens', "max_output_tokens",
		'price', "price",
		'inputs', NULL
	)),
	"tested_at", "max_run_tokens", "reads_images", "created_at", "tested_at"
FROM "user_model"
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Runs name an own model "own:<connection>:<model>" now, not "own:<saved model>".
UPDATE "run" SET "model" = 'own:' || "user_model"."id" || ':' || "user_model"."model_id"
FROM "user_model"
WHERE "run"."model" = 'own:' || "user_model"."id";--> statement-breakpoint
DROP TABLE "user_model" CASCADE;
