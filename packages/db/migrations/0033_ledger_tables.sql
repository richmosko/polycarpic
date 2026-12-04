CREATE TABLE "entity_journal_counter" (
	"entity_id" uuid PRIMARY KEY NOT NULL,
	"last_number" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "entity_journal_counter_last_number_check" CHECK ("entity_journal_counter"."last_number" >= 0)
);
--> statement-breakpoint
ALTER TABLE "entity_journal_counter" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "journal_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"journal_number" bigint NOT NULL,
	"posting_date" date NOT NULL,
	"description" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"reverses_entry_id" uuid,
	"replaces_entry_id" uuid,
	"source_ref" text,
	"created_txid" "xid8" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_entry_entity_id_journal_number_key" UNIQUE("entity_id","journal_number"),
	CONSTRAINT "journal_entry_entity_id_id_key" UNIQUE("entity_id","id"),
	CONSTRAINT "journal_entry_reverses_entry_id_key" UNIQUE("reverses_entry_id"),
	CONSTRAINT "journal_entry_replaces_entry_id_key" UNIQUE("replaces_entry_id"),
	CONSTRAINT "journal_entry_journal_number_check" CHECK ("journal_entry"."journal_number" >= 1),
	CONSTRAINT "journal_entry_posting_date_check" CHECK (isfinite("journal_entry"."posting_date")),
	CONSTRAINT "journal_entry_description_check" CHECK (char_length("journal_entry"."description") <= 500),
	CONSTRAINT "journal_entry_actor_kind_check" CHECK ("journal_entry"."actor_kind" IN ('user','rule','system')),
	CONSTRAINT "journal_entry_source_ref_check" CHECK (char_length("journal_entry"."source_ref") <= 200),
	CONSTRAINT "journal_entry_one_link_check" CHECK (num_nonnulls("journal_entry"."reverses_entry_id", "journal_entry"."replaces_entry_id") <= 1),
	CONSTRAINT "journal_entry_not_self_check" CHECK ("journal_entry"."reverses_entry_id" <> "journal_entry"."id" AND "journal_entry"."replaces_entry_id" <> "journal_entry"."id")
);
--> statement-breakpoint
ALTER TABLE "journal_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "journal_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"account_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"native_amount" numeric(20, 4) NOT NULL,
	"base_amount" numeric(20, 4) NOT NULL,
	"fx_rate" numeric(20, 10),
	"memo" text,
	CONSTRAINT "journal_line_entry_id_line_no_key" UNIQUE("entry_id","line_no"),
	CONSTRAINT "journal_line_line_no_check" CHECK ("journal_line"."line_no" BETWEEN 1 AND 500),
	CONSTRAINT "journal_line_currency_check" CHECK ("journal_line"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "journal_line_native_amount_nan_check" CHECK ("journal_line"."native_amount" <> 'NaN'),
	CONSTRAINT "journal_line_native_amount_nonzero_check" CHECK ("journal_line"."native_amount" <> 0),
	CONSTRAINT "journal_line_base_amount_nan_check" CHECK ("journal_line"."base_amount" <> 'NaN'),
	CONSTRAINT "journal_line_fx_rate_check" CHECK ("journal_line"."fx_rate" > 0 AND "journal_line"."fx_rate" <> 'NaN'),
	CONSTRAINT "journal_line_memo_check" CHECK (char_length("journal_line"."memo") <= 500)
);
--> statement-breakpoint
ALTER TABLE "journal_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ledger_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" uuid,
	"class" text NOT NULL,
	"normal_side" text NOT NULL,
	"currency" text NOT NULL,
	CONSTRAINT "ledger_account_entity_id_id_key" UNIQUE("entity_id","id"),
	CONSTRAINT "ledger_account_entity_id_number_key" UNIQUE("entity_id","number"),
	CONSTRAINT "ledger_account_number_check" CHECK (char_length("ledger_account"."number") BETWEEN 1 AND 20),
	CONSTRAINT "ledger_account_name_check" CHECK (char_length("ledger_account"."name") BETWEEN 1 AND 120),
	CONSTRAINT "ledger_account_class_check" CHECK ("ledger_account"."class" IN ('asset','liability','equity','income','expense')),
	CONSTRAINT "ledger_account_normal_side_check" CHECK ("ledger_account"."normal_side" IN ('debit','credit')),
	CONSTRAINT "ledger_account_currency_check" CHECK ("ledger_account"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "ledger_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entity_journal_counter" ADD CONSTRAINT "entity_journal_counter_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_reverses_fk" FOREIGN KEY ("entity_id","reverses_entry_id") REFERENCES "public"."journal_entry"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_replaces_fk" FOREIGN KEY ("entity_id","replaces_entry_id") REFERENCES "public"."journal_entry"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_entry_fk" FOREIGN KEY ("entity_id","entry_id") REFERENCES "public"."journal_entry"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_account_fk" FOREIGN KEY ("entity_id","account_id") REFERENCES "public"."ledger_account"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_parent_fk" FOREIGN KEY ("entity_id","parent_id") REFERENCES "public"."ledger_account"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_line_account_idx" ON "journal_line" USING btree ("entity_id","account_id");