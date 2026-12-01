CREATE TABLE "app"."instance_setting" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"value" integer NOT NULL,
	CONSTRAINT "instance_setting_key_unique" UNIQUE("key"),
	CONSTRAINT "instance_setting_key_check" CHECK ("app"."instance_setting"."key" IN ('invite_sends_per_user_day','invite_live_per_entity','invite_mails_per_address_day','invite_mails_per_instance_day','new_accounts_per_inviter')),
	CONSTRAINT "instance_setting_value_check" CHECK ("app"."instance_setting"."value" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."mail_outbox" DROP CONSTRAINT "mail_outbox_kind_check";--> statement-breakpoint
ALTER TABLE "invitation" ALTER COLUMN "token_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "consented_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "declined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "revoked_reason" text;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "offer_user_id" uuid;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "signup_user_id" uuid;--> statement-breakpoint
ALTER TABLE "invitation" ADD COLUMN "cap_refused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_offer_user_id_user_id_fk" FOREIGN KEY ("offer_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_signup_user_id_user_id_fk" FOREIGN KEY ("signup_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."mail_outbox" ADD CONSTRAINT "mail_outbox_kind_check" CHECK ("app"."mail_outbox"."kind" IN ('method_added','method_removed','backup_codes_replaced','backup_code_used','password_changed','provider_linked','provider_unlinked','second_step_reset','invitation','role_offer'));--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_consented_claimed_check" CHECK ("invitation"."consented_at" IS NULL OR "invitation"."claimed_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_revoked_reason_check" CHECK ("invitation"."revoked_reason" IN ('withdrawn','replaced','owner_transition'));--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_one_end" CHECK (pg_catalog.num_nonnulls("invitation"."accepted_at", "invitation"."revoked_at", "invitation"."declined_at") <= 1);