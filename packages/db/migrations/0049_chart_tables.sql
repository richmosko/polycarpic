CREATE TABLE "provider_category_map" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_category" text NOT NULL,
	"account_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_category_map_entity_provider_category_key" UNIQUE("entity_id","provider","provider_category"),
	CONSTRAINT "provider_category_map_provider_check" CHECK ("provider_category_map"."provider" ~ '^[a-z][a-z0-9-]{0,31}$'),
	CONSTRAINT "provider_category_map_category_check" CHECK (char_length("provider_category_map"."provider_category") BETWEEN 1 AND 100),
	CONSTRAINT "provider_category_map_category_text_check" CHECK ("provider_category_map"."provider_category" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]'),
	CONSTRAINT "provider_category_map_version_check" CHECK ("provider_category_map"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "provider_category_map" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chart_template" (
	"key" text PRIMARY KEY NOT NULL,
	CONSTRAINT "chart_template_key_check" CHECK ("chart_template"."key" ~ '^[a-z][a-z0-9_]{1,39}$')
);
--> statement-breakpoint
ALTER TABLE "chart_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chart_template_account" (
	"template_key" text NOT NULL,
	"number" text NOT NULL,
	"name" text NOT NULL,
	"parent_number" text,
	"class" text NOT NULL,
	"normal_side" text NOT NULL,
	"nature_class" text,
	"tax_tag" text,
	"system_key" text,
	CONSTRAINT "chart_template_account_template_key_number_key" UNIQUE("template_key","number"),
	CONSTRAINT "chart_template_account_class_check" CHECK ("chart_template_account"."class" IN ('asset','liability','equity','income','expense')),
	CONSTRAINT "chart_template_account_normal_side_check" CHECK ("chart_template_account"."normal_side" IN ('debit','credit')),
	CONSTRAINT "chart_template_account_template_key_check" CHECK ("chart_template_account"."template_key" ~ '^[a-z][a-z0-9_]{1,39}$'),
	CONSTRAINT "chart_template_account_name_check" CHECK (char_length("chart_template_account"."name") BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE "chart_template_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chart_template_for_type" (
	"system_key" text PRIMARY KEY NOT NULL,
	"template_key" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chart_template_for_type" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tax_tag" (
	"code" text PRIMARY KEY NOT NULL,
	"chart_group" text NOT NULL,
	CONSTRAINT "tax_tag_code_check" CHECK ("tax_tag"."code" ~ '^[a-z][a-z0-9_]{1,39}$'),
	CONSTRAINT "tax_tag_chart_group_check" CHECK ("tax_tag"."chart_group" IN ('income','investment_expense','deductible_expense','living_expense'))
);
--> statement-breakpoint
ALTER TABLE "tax_tag" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_batch" DROP CONSTRAINT "import_batch_counts_check";--> statement-breakpoint
ALTER TABLE "ledger_account" DROP CONSTRAINT "ledger_account_tax_tag_check";--> statement-breakpoint
ALTER TABLE "raw_transaction" ADD COLUMN "provider_category" text;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "system_key" text;--> statement-breakpoint
ALTER TABLE "provider_category_map" ADD CONSTRAINT "provider_category_map_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_category_map" ADD CONSTRAINT "provider_category_map_account_fk" FOREIGN KEY ("entity_id","account_id") REFERENCES "public"."ledger_account"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_template_account" ADD CONSTRAINT "chart_template_account_template_key_chart_template_key_fk" FOREIGN KEY ("template_key") REFERENCES "public"."chart_template"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_template_account" ADD CONSTRAINT "chart_template_account_tax_tag_tax_tag_code_fk" FOREIGN KEY ("tax_tag") REFERENCES "public"."tax_tag"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_template_for_type" ADD CONSTRAINT "chart_template_for_type_system_key_entity_type_system_key_fk" FOREIGN KEY ("system_key") REFERENCES "public"."entity_type"("system_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_template_for_type" ADD CONSTRAINT "chart_template_for_type_template_key_chart_template_key_fk" FOREIGN KEY ("template_key") REFERENCES "public"."chart_template"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batch" DROP COLUMN "needs_category";--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_entity_id_system_key_key" UNIQUE("entity_id","system_key");--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_counts_check" CHECK ("import_batch"."inserted" >= 0 AND "import_batch"."duplicate" >= 0);--> statement-breakpoint
ALTER TABLE "raw_transaction" ADD CONSTRAINT "raw_transaction_provider_category_check" CHECK (char_length("raw_transaction"."provider_category") BETWEEN 1 AND 100);--> statement-breakpoint
ALTER TABLE "raw_transaction" ADD CONSTRAINT "raw_transaction_provider_category_text_check" CHECK ("raw_transaction"."provider_category" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]');