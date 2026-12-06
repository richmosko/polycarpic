CREATE TABLE "import_batch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"range_from" date NOT NULL,
	"range_to" date NOT NULL,
	"inserted" integer DEFAULT 0 NOT NULL,
	"duplicate" integer DEFAULT 0 NOT NULL,
	"needs_category" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "import_batch_entity_id_connection_id_id_key" UNIQUE("entity_id","connection_id","id"),
	CONSTRAINT "import_batch_status_check" CHECK ("import_batch"."status" IN ('running','done','failed')),
	CONSTRAINT "import_batch_counts_check" CHECK ("import_batch"."inserted" >= 0 AND "import_batch"."duplicate" >= 0 AND "import_batch"."needs_category" >= 0)
);
--> statement-breakpoint
ALTER TABLE "import_batch" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."job_grant" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"entity_id" uuid NOT NULL,
	"jobs" text[] NOT NULL,
	"grant_hash" "bytea" NOT NULL,
	"enc" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"key_id" text NOT NULL,
	"alg_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "job_grant_hash_check" CHECK (octet_length("app"."job_grant"."grant_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "app"."job_grant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "provider_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"provider_account_ref" text NOT NULL,
	"name" text NOT NULL,
	"number_mask" text,
	"tracked" boolean DEFAULT true NOT NULL,
	"custodial_account_id" uuid,
	CONSTRAINT "provider_account_connection_id_ref_key" UNIQUE("connection_id","provider_account_ref"),
	CONSTRAINT "provider_account_entity_id_connection_id_id_key" UNIQUE("entity_id","connection_id","id"),
	CONSTRAINT "provider_account_ref_check" CHECK (char_length("provider_account"."provider_account_ref") BETWEEN 1 AND 200),
	CONSTRAINT "provider_account_name_check" CHECK (char_length("provider_account"."name") BETWEEN 1 AND 80),
	CONSTRAINT "provider_account_number_mask_check" CHECK ("provider_account"."number_mask" ~ '^[0-9A-Z]{4}$')
);
--> statement-breakpoint
ALTER TABLE "provider_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "provider_connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider" text NOT NULL,
	"source_type" text NOT NULL,
	"linked_by_user_id" uuid DEFAULT app.current_user_id() NOT NULL,
	"link_health" text DEFAULT 'ok' NOT NULL,
	"enc" "bytea",
	"ciphertext" "bytea",
	"key_id" text,
	"alg_version" integer,
	CONSTRAINT "provider_connection_entity_id_id_key" UNIQUE("entity_id","id"),
	CONSTRAINT "provider_connection_provider_check" CHECK ("provider_connection"."provider" ~ '^[a-z][a-z0-9-]{0,31}$'),
	CONSTRAINT "provider_connection_source_type_check" CHECK ("provider_connection"."source_type" IN ('aggregator','broker_api','file','manual')),
	CONSTRAINT "provider_connection_link_health_check" CHECK ("provider_connection"."link_health" IN ('ok','token_expired','principal_invalid','stale')),
	CONSTRAINT "provider_connection_credential_check" CHECK (("provider_connection"."enc" IS NULL) = ("provider_connection"."ciphertext" IS NULL) AND ("provider_connection"."enc" IS NULL) = ("provider_connection"."key_id" IS NULL) AND ("provider_connection"."enc" IS NULL) = ("provider_connection"."alg_version" IS NULL)),
	CONSTRAINT "provider_connection_no_credential_check" CHECK (("provider_connection"."source_type" NOT IN ('file','manual') AND "provider_connection"."provider" <> 'fake') OR "provider_connection"."enc" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "provider_connection" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "raw_transaction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"provider_account_id" uuid NOT NULL,
	"posted_date" date NOT NULL,
	"amount" numeric(20, 4) NOT NULL,
	"currency" text NOT NULL,
	"payee" text NOT NULL,
	"memo" text,
	"provider_txn_id" text,
	"dedup_hash" "bytea" NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	CONSTRAINT "raw_transaction_entity_id_dedup_hash_key" UNIQUE("entity_id","dedup_hash"),
	CONSTRAINT "raw_transaction_entity_id_id_key" UNIQUE("entity_id","id"),
	CONSTRAINT "raw_transaction_currency_check" CHECK ("raw_transaction"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "raw_transaction_amount_nan_check" CHECK ("raw_transaction"."amount" <> 'NaN'),
	CONSTRAINT "raw_transaction_posted_date_check" CHECK (isfinite("raw_transaction"."posted_date")),
	CONSTRAINT "raw_transaction_payee_check" CHECK (char_length("raw_transaction"."payee") <= 200),
	CONSTRAINT "raw_transaction_memo_check" CHECK (char_length("raw_transaction"."memo") <= 500),
	CONSTRAINT "raw_transaction_provider_txn_id_check" CHECK (char_length("raw_transaction"."provider_txn_id") <= 200),
	CONSTRAINT "raw_transaction_dedup_hash_check" CHECK (octet_length("raw_transaction"."dedup_hash") = 32),
	CONSTRAINT "raw_transaction_status_check" CHECK ("raw_transaction"."status" IN ('draft','posted'))
);
--> statement-breakpoint
ALTER TABLE "raw_transaction" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "raw_transaction_payload" (
	"raw_transaction_id" uuid PRIMARY KEY NOT NULL,
	"entity_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "raw_transaction_payload_size_check" CHECK (pg_column_size("raw_transaction_payload"."payload") <= 65536)
);
--> statement-breakpoint
ALTER TABLE "raw_transaction_payload" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_connection_fk" FOREIGN KEY ("entity_id","connection_id") REFERENCES "public"."provider_connection"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."job_grant" ADD CONSTRAINT "job_grant_connection_fk" FOREIGN KEY ("entity_id","connection_id") REFERENCES "public"."provider_connection"("entity_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_account" ADD CONSTRAINT "provider_account_connection_fk" FOREIGN KEY ("entity_id","connection_id") REFERENCES "public"."provider_connection"("entity_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_account" ADD CONSTRAINT "provider_account_custodial_fk" FOREIGN KEY ("entity_id","custodial_account_id") REFERENCES "public"."custodial_account"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_connection" ADD CONSTRAINT "provider_connection_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_connection" ADD CONSTRAINT "provider_connection_linked_by_user_id_fkey" FOREIGN KEY ("linked_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_transaction" ADD CONSTRAINT "raw_transaction_account_fk" FOREIGN KEY ("entity_id","connection_id","provider_account_id") REFERENCES "public"."provider_account"("entity_id","connection_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_transaction" ADD CONSTRAINT "raw_transaction_batch_fk" FOREIGN KEY ("entity_id","connection_id","batch_id") REFERENCES "public"."import_batch"("entity_id","connection_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raw_transaction_payload" ADD CONSTRAINT "raw_transaction_payload_raw_fk" FOREIGN KEY ("entity_id","raw_transaction_id") REFERENCES "public"."raw_transaction"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "raw_transaction_batch_idx" ON "raw_transaction" USING btree ("entity_id","batch_id");--> statement-breakpoint
-- POLY-64 (ruling F1, K12): the marker carries the job's scope, written only by app.enter_job (0038). Hand-written: the marker table is not in the drizzle schema.
ALTER TABLE app.tx_identity ADD COLUMN job_entity_id uuid;--> statement-breakpoint
ALTER TABLE app.tx_identity ADD COLUMN job_connection_id uuid;--> statement-breakpoint
ALTER TABLE app.tx_identity ADD CONSTRAINT tx_identity_job_scope_check CHECK ((kind ~ '^system:') = (job_entity_id IS NOT NULL));--> statement-breakpoint
ALTER TABLE app.tx_identity ADD CONSTRAINT tx_identity_job_connection_check CHECK (job_connection_id IS NULL OR kind ~ '^system:');--> statement-breakpoint
ALTER TABLE app.tx_identity ADD CONSTRAINT tx_identity_import_poll_check CHECK (kind <> 'system:import_poll' OR job_connection_id IS NOT NULL);
--> statement-breakpoint
-- The tables are born forced: no policy exists until 0038, so nothing is readable in between.
ALTER TABLE public.provider_connection FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.provider_account FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.import_batch FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.raw_transaction FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.raw_transaction_payload FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE app.job_grant FORCE ROW LEVEL SECURITY;
