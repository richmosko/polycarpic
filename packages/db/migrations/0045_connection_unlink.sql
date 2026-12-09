CREATE TABLE "app"."connection_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	CONSTRAINT "connection_request_kind_check" CHECK ("app"."connection_request"."kind" IN ('revoke','sync'))
);
--> statement-breakpoint
ALTER TABLE "app"."connection_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "provider_connection" DROP CONSTRAINT "provider_connection_no_credential_check";--> statement-breakpoint
ALTER TABLE "provider_connection" ADD COLUMN "state" text DEFAULT 'linked' NOT NULL;--> statement-breakpoint
ALTER TABLE "provider_connection" ADD COLUMN "unlinked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."connection_request" ADD CONSTRAINT "connection_request_connection_fk" FOREIGN KEY ("entity_id","connection_id") REFERENCES "public"."provider_connection"("entity_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."connection_request" ADD CONSTRAINT "connection_request_requested_by_fkey" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connection_request_open_key" ON "app"."connection_request" USING btree ("connection_id","kind") WHERE "app"."connection_request"."done_at" IS NULL;--> statement-breakpoint
ALTER TABLE "provider_connection" ADD CONSTRAINT "provider_connection_state_check" CHECK ("provider_connection"."state" IN ('linked','unlinking','unlinked'));--> statement-breakpoint
ALTER TABLE "provider_connection" ADD CONSTRAINT "provider_connection_unlinked_check" CHECK (("provider_connection"."state" = 'unlinked') = ("provider_connection"."unlinked_at" IS NOT NULL) AND ("provider_connection"."state" <> 'unlinked' OR "provider_connection"."enc" IS NULL));--> statement-breakpoint
ALTER TABLE "provider_connection" ADD CONSTRAINT "provider_connection_no_credential_check" CHECK (("provider_connection"."source_type" NOT IN ('file','manual') AND "provider_connection"."provider" <> 'fake' AND "provider_connection"."provider" !~ '^fake-') OR "provider_connection"."enc" IS NULL);