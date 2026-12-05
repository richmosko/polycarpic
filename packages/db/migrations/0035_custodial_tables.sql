CREATE TABLE "custodial_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"institution" text NOT NULL,
	"account_type" text NOT NULL,
	"number_mask" text,
	"currency" text DEFAULT 'USD' NOT NULL,
	CONSTRAINT "custodial_account_entity_id_id_key" UNIQUE("entity_id","id"),
	CONSTRAINT "custodial_account_name_check" CHECK (char_length("custodial_account"."name") BETWEEN 1 AND 80),
	CONSTRAINT "custodial_account_institution_check" CHECK (char_length("custodial_account"."institution") BETWEEN 1 AND 80),
	CONSTRAINT "custodial_account_account_type_check" CHECK ("custodial_account"."account_type" IN ('checking','savings','brokerage','crypto_wallet','credit_card','tax_authority')),
	CONSTRAINT "custodial_account_number_mask_check" CHECK ("custodial_account"."number_mask" ~ '^[0-9A-Z]{4}$'),
	CONSTRAINT "custodial_account_currency_check" CHECK ("custodial_account"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "custodial_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "nature_class" text;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "custodial_account_id" uuid;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD COLUMN "tax_tag" text;--> statement-breakpoint
ALTER TABLE "custodial_account" ADD CONSTRAINT "custodial_account_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_custodial_fk" FOREIGN KEY ("entity_id","custodial_account_id") REFERENCES "public"."custodial_account"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_account_custodial_nature_key" ON "ledger_account" USING btree ("custodial_account_id","nature_class") WHERE "ledger_account"."custodial_account_id" IS NOT NULL AND "ledger_account"."nature_class" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_account_entity_nature_key" ON "ledger_account" USING btree ("entity_id","nature_class") WHERE "ledger_account"."custodial_account_id" IS NULL AND "ledger_account"."nature_class" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_nature_class_check" CHECK ("ledger_account"."nature_class" IN ('cash','fixed_income','marketable','alternative'));--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_nature_asset_check" CHECK ("ledger_account"."nature_class" IS NULL OR "ledger_account"."class" = 'asset');--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_tax_tag_check" CHECK ("ledger_account"."tax_tag" IN ('st_gain','lt_gain'));