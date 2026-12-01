CREATE TABLE "free_credit_top_up" (
	"github_id" bigint NOT NULL,
	"month" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "free_credit_top_up_github_id_month_pk" PRIMARY KEY("github_id","month")
);
