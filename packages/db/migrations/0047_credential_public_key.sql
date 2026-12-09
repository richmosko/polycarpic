CREATE TABLE "app"."credential_public_key" (
	"key_id" text PRIMARY KEY NOT NULL,
	"public_key" "bytea" NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "credential_public_key_key_id_check" CHECK ("app"."credential_public_key"."key_id" ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
	CONSTRAINT "credential_public_key_public_key_check" CHECK (octet_length("app"."credential_public_key"."public_key") = 32)
);
--> statement-breakpoint
ALTER TABLE "provider_connection" DROP CONSTRAINT "provider_connection_link_health_check";--> statement-breakpoint
ALTER TABLE "provider_connection" ADD CONSTRAINT "provider_connection_link_health_check" CHECK ("provider_connection"."link_health" IN ('ok','token_expired','principal_invalid','stale','key_unavailable'));