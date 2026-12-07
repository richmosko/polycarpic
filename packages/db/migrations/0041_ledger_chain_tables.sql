CREATE TABLE "journal_chain" (
	"entity_id" uuid NOT NULL,
	"journal_number" bigint NOT NULL,
	"entry_id" uuid NOT NULL,
	"prev_hash" "bytea" NOT NULL,
	"entry_hash" "bytea" NOT NULL,
	"alg_version" smallint NOT NULL,
	CONSTRAINT "journal_chain_entity_id_journal_number_pk" PRIMARY KEY("entity_id","journal_number"),
	CONSTRAINT "journal_chain_entry_id_key" UNIQUE("entry_id"),
	CONSTRAINT "journal_chain_journal_number_check" CHECK ("journal_chain"."journal_number" >= 1),
	CONSTRAINT "journal_chain_prev_hash_check" CHECK (octet_length("journal_chain"."prev_hash") = 32),
	CONSTRAINT "journal_chain_entry_hash_check" CHECK (octet_length("journal_chain"."entry_hash") = 32),
	CONSTRAINT "journal_chain_alg_version_check" CHECK ("journal_chain"."alg_version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "journal_chain" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entity_journal_counter" ADD COLUMN "head_number" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Hand edit (POLY-109 ruling §2): no NOT NULL here, because a populated counter has no seed yet; 0042 fills it and sets NOT NULL. The snapshot keeps NOT NULL.
ALTER TABLE "entity_journal_counter" ADD COLUMN "head_hash" "bytea";--> statement-breakpoint
ALTER TABLE "journal_chain" ADD CONSTRAINT "journal_chain_entity_id_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_chain" ADD CONSTRAINT "journal_chain_entry_fk" FOREIGN KEY ("entity_id","entry_id") REFERENCES "public"."journal_entry"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_journal_counter" ADD CONSTRAINT "entity_journal_counter_head_number_check" CHECK ("entity_journal_counter"."head_number" >= 0);--> statement-breakpoint
ALTER TABLE "entity_journal_counter" ADD CONSTRAINT "entity_journal_counter_head_hash_check" CHECK (octet_length("entity_journal_counter"."head_hash") = 32);