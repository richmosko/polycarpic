-- POLY-196 Addendum 2: the two bank-category text checks refuse what cleanBankText now removes (BANK_TEXT_CONTROLS, schema/import.ts).
ALTER TABLE "provider_category_map" DROP CONSTRAINT "provider_category_map_category_text_check";--> statement-breakpoint
ALTER TABLE "raw_transaction" DROP CONSTRAINT "raw_transaction_provider_category_text_check";--> statement-breakpoint
ALTER TABLE "import_batch" ADD COLUMN "failure_code" text;--> statement-breakpoint
ALTER TABLE "import_batch" ADD COLUMN "failure_rows" integer;--> statement-breakpoint
-- POLY-196 §3: every batch that failed before this migration carries the backfill code, before the CHECKs below require one. The table
-- is FORCE ROW LEVEL SECURITY and the owner has no policy, so the backfill runs with the force lifted, inside this migration's transaction.
ALTER TABLE public.import_batch NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE public.import_batch SET failure_code = 'unrecorded' WHERE status = 'failed';--> statement-breakpoint
ALTER TABLE public.import_batch FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_failure_check" CHECK (("import_batch"."status" = 'failed') = ("import_batch"."failure_code" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_failure_code_check" CHECK ("import_batch"."failure_code" IN ('parser_unavailable','parser_timeout','parser_crashed','parse_failed','input_too_large','answer_too_large','too_many_rows','answer_invalid','row_shape','row_field','row_range','row_account','row_duplicate','run_timeout','internal','unrecorded'));--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_failure_rows_check" CHECK (CASE WHEN "import_batch"."failure_code" IN ('row_shape','row_field','row_range','row_account','row_duplicate') THEN "import_batch"."failure_rows" IS NOT NULL AND "import_batch"."failure_rows" >= 1 ELSE "import_batch"."failure_rows" IS NULL END);--> statement-breakpoint
ALTER TABLE "provider_category_map" ADD CONSTRAINT "provider_category_map_category_text_check" CHECK ("provider_category_map"."provider_category" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff\U000e0000-\U000e007f]');--> statement-breakpoint
ALTER TABLE "raw_transaction" ADD CONSTRAINT "raw_transaction_provider_category_text_check" CHECK ("raw_transaction"."provider_category" !~ '[\x01-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff\U000e0000-\U000e007f]');--> statement-breakpoint
-- The worker records why a run failed (recordFailedBatch); 0038 L106 holds its other UPDATE columns.
GRANT UPDATE (failure_code, failure_rows) ON public.import_batch TO poly_worker;
