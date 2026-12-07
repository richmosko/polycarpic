CREATE TABLE "draft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"raw_transaction_id" uuid NOT NULL,
	"memo" text,
	"entry_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bumped_xact" "xid8" NOT NULL,
	"bumped_at" timestamp with time zone NOT NULL,
	CONSTRAINT "draft_raw_transaction_id_key" UNIQUE("raw_transaction_id"),
	CONSTRAINT "draft_entity_id_id_key" UNIQUE("entity_id","id"),
	CONSTRAINT "draft_memo_check" CHECK (char_length("draft"."memo") BETWEEN 1 AND 500),
	CONSTRAINT "draft_memo_text_check" CHECK ("draft"."memo" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]'),
	CONSTRAINT "draft_actor_kind_check" CHECK ("draft"."actor_kind" = 'user')
);
--> statement-breakpoint
ALTER TABLE "draft" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "draft_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"line_no" smallint NOT NULL,
	"account_id" uuid,
	"side" text NOT NULL,
	"amount" numeric(20, 4) NOT NULL,
	"memo" text,
	CONSTRAINT "draft_line_draft_id_line_no_key" UNIQUE("draft_id","line_no"),
	CONSTRAINT "draft_line_entity_id_id_key" UNIQUE("entity_id","id"),
	CONSTRAINT "draft_line_line_no_check" CHECK ("draft_line"."line_no" BETWEEN 1 AND 50),
	CONSTRAINT "draft_line_side_check" CHECK ("draft_line"."side" IN ('debit','credit')),
	CONSTRAINT "draft_line_amount_check" CHECK ("draft_line"."amount" > 0),
	CONSTRAINT "draft_line_amount_nan_check" CHECK ("draft_line"."amount" <> 'NaN'),
	CONSTRAINT "draft_line_amount_cents_check" CHECK ("draft_line"."amount" = round("draft_line"."amount", 2)),
	CONSTRAINT "draft_line_memo_check" CHECK (char_length("draft_line"."memo") <= 500),
	CONSTRAINT "draft_line_memo_text_check" CHECK ("draft_line"."memo" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]')
);
--> statement-breakpoint
ALTER TABLE "draft_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"match_kind" text NOT NULL,
	"pattern" text NOT NULL,
	"offset_account_id" uuid NOT NULL,
	"source_raw_transaction_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_entity_id_match_kind_pattern_key" UNIQUE("entity_id","match_kind","pattern"),
	CONSTRAINT "rule_match_kind_check" CHECK ("rule"."match_kind" IN ('equals','starts_with','contains')),
	CONSTRAINT "rule_pattern_check" CHECK (char_length("rule"."pattern") BETWEEN 1 AND 100),
	CONSTRAINT "rule_pattern_text_check" CHECK ("rule"."pattern" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]')
);
--> statement-breakpoint
ALTER TABLE "rule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "raw_transaction" DROP CONSTRAINT "raw_transaction_status_check";--> statement-breakpoint
ALTER TABLE "raw_transaction" ALTER COLUMN "status" SET DEFAULT 'unposted';--> statement-breakpoint
-- POLY-191 decision 11, D55: the raw status `draft` is renamed. Hand-written. The table is forced and its owner has no policy, so FORCE comes
-- off for this one statement and goes back on before the file's next line. No trigger is touched: raw_transaction_90_frozen still fires, and a
-- posted row is not selected.
ALTER TABLE public.raw_transaction NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE public.raw_transaction SET status = 'unposted' WHERE status = 'draft';--> statement-breakpoint
ALTER TABLE public.raw_transaction FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "draft" ADD CONSTRAINT "draft_raw_fk" FOREIGN KEY ("entity_id","raw_transaction_id") REFERENCES "public"."raw_transaction"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft" ADD CONSTRAINT "draft_entry_fk" FOREIGN KEY ("entity_id","entry_id") REFERENCES "public"."journal_entry"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft" ADD CONSTRAINT "draft_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_line" ADD CONSTRAINT "draft_line_draft_fk" FOREIGN KEY ("entity_id","draft_id") REFERENCES "public"."draft"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draft_line" ADD CONSTRAINT "draft_line_account_fk" FOREIGN KEY ("entity_id","account_id") REFERENCES "public"."ledger_account"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule" ADD CONSTRAINT "rule_offset_account_fk" FOREIGN KEY ("entity_id","offset_account_id") REFERENCES "public"."ledger_account"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule" ADD CONSTRAINT "rule_source_raw_fk" FOREIGN KEY ("entity_id","source_raw_transaction_id") REFERENCES "public"."raw_transaction"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_account_custodial_liability_key" ON "ledger_account" USING btree ("custodial_account_id") WHERE "ledger_account"."custodial_account_id" IS NOT NULL AND "ledger_account"."class" = 'liability';--> statement-breakpoint
ALTER TABLE "raw_transaction" ADD CONSTRAINT "raw_transaction_status_check" CHECK ("raw_transaction"."status" IN ('unposted','posted'));--> statement-breakpoint
ALTER TABLE "journal_entry" ADD CONSTRAINT "journal_entry_description_text_check" CHECK ("journal_entry"."description" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]');--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_memo_text_check" CHECK ("journal_line"."memo" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]');--> statement-breakpoint
-- The tables are born forced: no policy exists until 0040, so nothing is readable in between (D6).
ALTER TABLE public.draft FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.draft_line FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.rule FORCE ROW LEVEL SECURITY;
