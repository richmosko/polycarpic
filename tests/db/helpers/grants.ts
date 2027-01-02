// POLY-171 A8: every privilege poly_operator, poly_worker and poly_govern hold, as the catalog answers it (has_*_privilege, so PUBLIC and
// membership are included): tables and views, sequences, columns beyond the table privilege, routines, schemas, and role membership both ways.
// One line per (role, kind, object). Extension-owned routines are skipped: no migration grants them.
import { must } from './sql.ts';

const THREE = ['poly_operator', 'poly_worker', 'poly_govern'];
const snapshotSql = (roles: string[]) => `
WITH r(role) AS (VALUES ${roles.map((x) => `('${x}')`).join(', ')}),
ns AS (SELECT oid, nspname FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema') AND nspname !~ '^pg_(toast|temp)'),
rel AS (SELECT c.oid, c.relkind, ns.nspname || '.' || c.relname AS name FROM pg_class c JOIN ns ON ns.oid = c.relnamespace),
g(role, kind, object, priv) AS (
  SELECT role, 'table', name, p FROM r, rel, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) p
   WHERE rel.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_table_privilege(role, rel.oid, p)
  UNION ALL
  SELECT role, 'sequence', name, p FROM r, rel, unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) p
   WHERE rel.relkind = 'S' AND has_sequence_privilege(role, rel.oid, p)
  UNION ALL
  SELECT role, 'column', rel.name || '.' || a.attname, p FROM r, rel JOIN pg_attribute a ON a.attrelid = rel.oid AND a.attnum > 0 AND NOT a.attisdropped,
         unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p
   WHERE rel.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_column_privilege(role, rel.oid, a.attnum, p) AND NOT has_table_privilege(role, rel.oid, p)
  UNION ALL
  SELECT role, 'routine', f.oid::regprocedure::text, 'EXECUTE' FROM r, pg_proc f JOIN ns ON ns.oid = f.pronamespace
   WHERE has_function_privilege(role, f.oid, 'EXECUTE') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = f.oid AND d.deptype = 'e')
  UNION ALL
  SELECT role, 'schema', ns.nspname, p FROM r, ns, unnest(ARRAY['USAGE', 'CREATE']) p WHERE has_schema_privilege(role, ns.oid, p)
  UNION ALL
  SELECT role, 'membership', 'member of ' || g.rolname, concat_ws(',', CASE WHEN a.inherit_option THEN 'inherit' END, CASE WHEN a.set_option THEN 'set' END, CASE WHEN a.admin_option THEN 'admin' END)
    FROM r JOIN pg_roles m ON m.rolname = role JOIN pg_auth_members a ON a.member = m.oid JOIN pg_roles g ON g.oid = a.roleid
  UNION ALL
  SELECT role, 'membership', 'granted to ' || m.rolname, concat_ws(',', CASE WHEN a.inherit_option THEN 'inherit' END, CASE WHEN a.set_option THEN 'set' END, CASE WHEN a.admin_option THEN 'admin' END)
    FROM r JOIN pg_roles g ON g.rolname = role JOIN pg_auth_members a ON a.roleid = g.oid JOIN pg_roles m ON m.oid = a.member
)
SELECT role || ' ' || kind || ' ' || object || ' [' || string_agg(DISTINCT priv, ' ' ORDER BY priv) || ']' FROM g GROUP BY role, kind, object`;

/** Sorted here, not by the server: the order must not depend on the database collation. */
export const grantSnapshot = (db: string, roles: string[] = THREE): string[] => must(snapshotSql(roles), db).rows.map((r) => r[0]!).sort();

/**
 * POLY-169 R9, as seceng's A1.2 and A3.2 state it exactly: what the migration 0027 may add to the three roles' privileges, and nothing
 * else. A later reset replaces the row by DELETE then INSERT, so only three columns are ever updated. Both definers are poly_govern's, so
 * their owner executes them. has_password is the one column of public.account poly_govern gains beside the two it held.
 */
/**
 * POLY-64 (seceng, security-review.md second batch row 6): the 38 entries 0037 and 0038 add to the three snapshotted roles, each read against the migration.
 * poly_govern owns the two audit trigger functions (its own EXECUTE); poly_worker gets the import tables' column grants, the table SELECTs and EXECUTE on the
 * scope readers and job_schedule. No poly_operator entry; poly_app is not snapshotted here (its list is tests/db/pgtap/11_poly_app_grants.sql).
 */
export const IMPORT_GRANTS = [
  // POLY-194 (ruling 1.2, 1.4): poly_govern reads three connection columns for the audit triggers, owns the two new audit functions; poly_worker runs finish_unlink.
  'poly_govern column public.provider_connection.entity_id [SELECT]',
  'poly_govern column public.provider_connection.id [SELECT]',
  'poly_govern column public.provider_connection.provider [SELECT]',
  // POLY-205 (ruling 5.2, 5.4): the replace audit's trigger function (its owner's own EXECUTE) and the worker's publish definer.
  'poly_govern routine app.audit_credential_key_replaced() [EXECUTE]',
  'poly_worker routine app.publish_credential_keys(text[],bytea[]) [EXECUTE]',
  'poly_govern routine app.audit_connection_linked() [EXECUTE]',
  'poly_govern routine app.audit_connection_request() [EXECUTE]',
  'poly_govern routine app.audit_connection_state() [EXECUTE]',
  'poly_govern routine app.audit_provider_account_mapped() [EXECUTE]',
  'poly_worker column public.import_batch.connection_id [INSERT]',
  'poly_worker column public.import_batch.duplicate [UPDATE]',
  'poly_worker column public.import_batch.entity_id [INSERT]',
  'poly_worker column public.import_batch.failure_code [UPDATE]',
  'poly_worker column public.import_batch.failure_rows [UPDATE]',
  'poly_worker column public.import_batch.finished_at [UPDATE]',
  'poly_worker column public.import_batch.inserted [UPDATE]',
  'poly_worker column public.import_batch.range_from [INSERT]',
  'poly_worker column public.import_batch.range_to [INSERT]',
  'poly_worker column public.import_batch.status [INSERT UPDATE]',
  'poly_worker column public.provider_account.connection_id [INSERT]',
  'poly_worker column public.provider_account.entity_id [INSERT]',
  'poly_worker column public.provider_account.name [INSERT UPDATE]',
  'poly_worker column public.provider_account.number_mask [INSERT]',
  'poly_worker column public.provider_account.provider_account_ref [INSERT]',
  'poly_worker column public.raw_transaction.amount [INSERT]',
  'poly_worker column public.raw_transaction.batch_id [INSERT]',
  'poly_worker column public.raw_transaction.connection_id [INSERT]',
  'poly_worker column public.raw_transaction.currency [INSERT]',
  'poly_worker column public.raw_transaction.dedup_hash [INSERT]',
  'poly_worker column public.raw_transaction.entity_id [INSERT]',
  'poly_worker column public.raw_transaction.memo [INSERT]',
  'poly_worker column public.raw_transaction.payee [INSERT]',
  'poly_worker column public.raw_transaction.posted_date [INSERT]',
  'poly_worker column public.raw_transaction.provider_account_id [INSERT]',
  'poly_worker column public.raw_transaction.provider_category [INSERT]',
  'poly_worker column public.raw_transaction.provider_txn_id [INSERT]',
  'poly_worker column public.raw_transaction_payload.entity_id [INSERT]',
  'poly_worker column public.raw_transaction_payload.payload [INSERT]',
  'poly_worker column public.raw_transaction_payload.raw_transaction_id [INSERT]',
  'poly_worker routine app.finish_unlink() [EXECUTE]',
  'poly_worker routine app.job_connection_id() [EXECUTE]',
  'poly_worker routine app.job_entity_id() [EXECUTE]',
  'poly_worker routine app.job_schedule(text) [EXECUTE]',
  'poly_worker table public.import_batch [SELECT]',
  'poly_worker table public.provider_account [SELECT]',
  'poly_worker table public.provider_connection [SELECT]',
  'poly_worker table public.raw_transaction [SELECT]',
  'poly_worker table public.raw_transaction_payload [SELECT]',
];

/** POLY-191 D29, seceng D4: the rule audit trigger is poly_govern's own function; EXECUTE is granted to no other role. */
export const POSTING_GRANTS = [
  'poly_govern routine app.audit_rule_change() [EXECUTE]',
  // POLY-65 S21: the audit functions of the bank-category map and of account create, rename, inactive and remove (POLY-210 K8)
  'poly_govern routine app.audit_provider_category_map() [EXECUTE]',
  'poly_govern routine app.audit_account_change() [EXECUTE]',
];

/** POLY-109 (ruling §5.3): what 0042 adds to the three snapshotted roles. poly_verify's own reach is pinned in ledger-chain-grants.test.ts. */
export const CHAIN_GRANTS = ['poly_worker routine app.verify_chain(uuid) [EXECUTE]', 'poly_worker routine app.verify_targets() [EXECUTE]'];

/** POLY-166 (ruling R1, R1b): poly_govern executes the lock predicate (its definers call it) and owns the one-user reset_pending. */
// POLY-110 Addendum J4: the export definers' reach (RV4 columns, the sequence read, the begin evidence) and the mail actor's one EXECUTE.
export const EXPORT_GRANTS = [
  ...['entity_id', 'head_number'].map((c) => `poly_govern column public.entity_journal_counter.${c} [SELECT]`),
  ...['alg_version', 'entity_id', 'entry_hash', 'journal_number'].map((c) => `poly_govern column public.journal_chain.${c} [SELECT]`),
  ...['begin_export(uuid)', 'complete_export(uuid,text,bigint)', 'export_mail_actor(uuid)', 'refuse_open_export()'].map((f) => `poly_govern routine app.${f} [EXECUTE]`),
  'poly_govern table app.entity_write_seq [SELECT]', 'poly_govern table app.export_begun [DELETE INSERT SELECT]',
  'poly_worker routine app.export_mail_actor(uuid) [EXECUTE]',
];
/** POLY-220 (ruling §3.5): the feed audit trigger function is poly_govern's, executed by the trigger owner path. */
export const FEED_GRANTS = [
  'poly_govern routine app.audit_feed_range() [EXECUTE]',
  // POLY-253 (0064): the first import clears the feed-start mark the map set.
  'poly_worker column public.provider_account.first_import_from [UPDATE]',
  // POLY-204 (0065): the schedule's audit trigger function is poly_govern's, as audit_feed_range
  'poly_govern routine app.audit_import_schedule() [EXECUTE]',
];
// POLY-303 (0070): the seat-change trigger function, and the member lister it calls.
// POLY-305 (0071): the writer names the entity in the column and the reader compares it; the reader asks the audit trail whether a removal happened.
/** POLY-193 (0073): the writers of link and import notices, who they tell, what they read of a batch, and the worker's flagging call. */
export const LINK_NOTICE_GRANTS = [...['connection_id', 'entity_id', 'finished_at', 'id', 'started_at', 'status'].map((c) => `poly_govern column public.import_batch.${c} [SELECT]`),
  'poly_govern routine app.manager_user_ids(uuid) [EXECUTE]', 'poly_govern routine app.note_import_failed() [EXECUTE]', 'poly_govern routine app.note_link_health() [EXECUTE]',
  'poly_worker routine app.flag_lost_links() [EXECUTE]'];
export const SEAT_NOTICE_GRANTS = ['poly_govern routine app.note_seat_change() [EXECUTE]', 'poly_govern routine app.seated_user_ids(uuid) [EXECUTE]',
  'poly_govern column public.audit_event.entity_id [SELECT]', 'poly_govern column public.notification.entity_id [INSERT SELECT]'];
export const LOCK_GRANTS = ['poly_govern routine app.reset_pending(uuid) [EXECUTE]', 'poly_govern routine app.seat_locked(uuid,uuid) [EXECUTE]'];

export const RESET_CODE_GRANTS = [
  'poly_govern column app.reset_code.attempts [UPDATE]',
  'poly_govern column app.reset_code.confirmed_session_id [UPDATE]',
  'poly_govern column app.reset_code.voided_at [UPDATE]',
  'poly_govern column public.account.has_password [SELECT]',
  'poly_govern routine app.confirm_reset_code(text) [EXECUTE]',
  'poly_govern routine app.reset_pending() [EXECUTE]',
  'poly_govern table app.reset_code [DELETE INSERT SELECT]',
];
/**
 * POLY-174 (ruling R1 "Grants and policies" and addendum A1): what 0031 changes for the three roles. poly_worker gains the arming
 * definer alone. poly_govern writes invitations (INSERT, and the listed UPDATE columns), reads the entity's name and purge mark, the
 * caps table and its own notices, and owns the new functions (an owner executes its own; issue_row is issue_invitation's and
 * issue_offer's body). Its EXECUTE on app.recent_auth_ok() is what lets the step-up check sit inside the definers (R7.1).
 * INSERT on invitation stays column-exact (seceng on 0031): entity_id, inviter_user_id and offer_user_id join the five it held.
 * The `removed` lines are old column grants the snapshot now reports on one line with a second privilege.
 */
export const OFFER_GRANTS = {
  added: [
    'poly_govern column public.entity.name [INSERT SELECT]',
    'poly_govern column public.entity.purged_at [SELECT]',
    ...['entity_id', 'inviter_user_id', 'offer_user_id'].map((c) => `poly_govern column public.invitation.${c} [INSERT]`),
    ...['cap_refused_at', 'consented_at', 'declined_at', 'revoked_reason', 'signup_user_id'].map((c) => `poly_govern column public.invitation.${c} [UPDATE]`),
    'poly_govern column public.invitation.token_hash [INSERT UPDATE]',
    ...['created_at', 'id', 'read_at'].map((c) => `poly_govern column public.notification.${c} [SELECT]`),
    ...['kind', 'payload', 'recipient_user_id'].map((c) => `poly_govern column public.notification.${c} [INSERT SELECT]`),
    ...['accept_offer(uuid)', 'arm_invitation(uuid,bytea)', 'decline_offer(uuid)', 'entity_invitations()', 'issue_invitation(uuid,text,text)', 'issue_offer(uuid,uuid,text)',
      'issue_row(uuid,text,text,uuid,text)', 'member_role(uuid,uuid)', 'my_notices()', 'my_offer_by_token(bytea)', 'my_offers()', 'note_new_account_cap(bytea,text)',
      'recent_auth_ok()', 'withdraw_invitation(uuid)', 'withdraw_offers_on_change()'].map((f) => `poly_govern routine app.${f} [EXECUTE]`),
    'poly_govern table app.instance_setting [SELECT]',
    'poly_worker routine app.arm_invitation(uuid,bytea) [EXECUTE]',
  ],
  removed: [
    'poly_govern column public.entity.name [INSERT]',
    'poly_govern column public.invitation.token_hash [INSERT]',
    ...['kind', 'payload', 'recipient_user_id'].map((c) => `poly_govern column public.notification.${c} [INSERT]`),
  ],
};
/** `base` as 0031 leaves it. */
export const withOffers = (base: string[]): string[] => [...base.filter((x) => !OFFER_GRANTS.removed.includes(x)), ...OFFER_GRANTS.added];
/** POLY-174: poly_auth gains exactly this (the cap's note, O4). */
export const AUTH_OFFER_GRANTS = ['poly_auth routine app.note_new_account_cap(bytea,text) [EXECUTE]'];

/** POLY-169 R9: poly_auth gains exactly this. */
export const AUTH_RESET_CODE_GRANTS = ['poly_auth routine app.confirm_reset_code(text) [EXECUTE]'];

/** poly_auth's privileges, captured on 88e894bb (migrations through 0026; every product file is 90943df5's). */
export const AUTH_BASE_GRANTS: string[] = `
poly_auth column public.session.created_at [INSERT]
poly_auth column public.session.expires_at [INSERT UPDATE]
poly_auth column public.session.id [INSERT]
poly_auth column public.session.ip_address [INSERT UPDATE]
poly_auth column public.session.token [INSERT UPDATE]
poly_auth column public.session.updated_at [INSERT UPDATE]
poly_auth column public.session.user_agent [INSERT UPDATE]
poly_auth column public.session.user_id [INSERT]
poly_auth column public.user.created_at [INSERT]
poly_auth column public.user.email [INSERT UPDATE]
poly_auth column public.user.email_verified [INSERT UPDATE]
poly_auth column public.user.id [INSERT]
poly_auth column public.user.image [INSERT UPDATE]
poly_auth column public.user.name [INSERT UPDATE]
poly_auth column public.user.two_factor_enabled [INSERT]
poly_auth column public.user.updated_at [INSERT UPDATE]
poly_auth routine app.accept_invitations(bytea) [EXECUTE]
poly_auth routine app.attach_session_handle(uuid,text) [EXECUTE]
poly_auth routine app.begin_step_up(text,bytea) [EXECUTE]
poly_auth routine app.cancel_method_hold(text) [EXECUTE]
poly_auth routine app.check_factor_removal(uuid,text,uuid) [EXECUTE]
poly_auth routine app.claim_invitations(bytea,text) [EXECUTE]
poly_auth routine app.complete_step_up(text,uuid,bigint) [EXECUTE]
poly_auth routine app.confirm_email_challenge(text) [EXECUTE]
poly_auth routine app.consume_passkey_grant() [EXECUTE]
poly_auth routine app.current_session_id() [EXECUTE]
poly_auth routine app.current_user_id() [EXECUTE]
poly_auth routine app.enrol_proof(text) [EXECUTE]
poly_auth routine app.enrolment_grant_live() [EXECUTE]
poly_auth routine app.enter_auth_session(text) [EXECUTE]
poly_auth routine app.enter_new_user(uuid) [EXECUTE]
poly_auth routine app.fresh_sign_in() [EXECUTE]
poly_auth routine app.invitation_live(bytea) [EXECUTE]
poly_auth routine app.issue_email_challenge(text) [EXECUTE]
poly_auth routine app.method_held(text,uuid) [EXECUTE]
poly_auth routine app.note_totp_step(uuid,bigint) [EXECUTE]
poly_auth routine app.provision_person() [EXECUTE]
poly_auth routine app.record_step_up_failure() [EXECUTE]
poly_auth routine app.set_two_factor_enabled(boolean) [EXECUTE]
poly_auth routine app.step_up_challenge_hash(uuid) [EXECUTE]
poly_auth routine app.step_up_fresh() [EXECUTE]
poly_auth routine app.take_recent_auth_stamp(uuid) [EXECUTE]
poly_auth schema app [USAGE]
poly_auth schema drizzle [USAGE]
poly_auth schema public [USAGE]
poly_auth table app.tx_identity [SELECT]
poly_auth table drizzle.__drizzle_migrations [SELECT]
poly_auth table public.account [DELETE INSERT SELECT UPDATE]
poly_auth table public.passkey [DELETE INSERT SELECT UPDATE]
poly_auth table public.session [DELETE SELECT]
poly_auth table public.two_factor [DELETE INSERT SELECT UPDATE]
poly_auth table public.user [SELECT]
poly_auth table public.verification [DELETE INSERT SELECT UPDATE]
`.trim().split('\n');

/** Captured on 73cc8ac7 (migrations through 0025, the same as 6de0f7c0; unchanged at 88e894bb, re-measured by POLY-169d). A migration that changes one of the three roles' privileges changes this list on purpose. */
export const BASE_GRANTS: string[] = `
poly_govern column public.account.provider_id [SELECT]
poly_govern column public.account.user_id [SELECT]
poly_govern column public.audit_event.actor [SELECT]
poly_govern column public.audit_event.created_at [SELECT]
poly_govern column public.audit_event.kind [SELECT]
poly_govern column public.audit_event.subject_user_id [SELECT]
poly_govern column public.entity.founding_owner_user_id [UPDATE]
poly_govern column public.entity.id [SELECT]
poly_govern column public.entity.name [INSERT]
poly_govern column public.entity.self_user_id [INSERT SELECT]
poly_govern column public.entity.type_id [INSERT]
poly_govern column public.entity_type.id [SELECT]
poly_govern column public.entity_type.system_key [SELECT]
poly_govern column public.invitation.accepted_at [UPDATE]
poly_govern column public.invitation.claimed_at [UPDATE]
poly_govern column public.invitation.claimed_user_id [UPDATE]
poly_govern column public.invitation.email [INSERT]
poly_govern column public.invitation.expires_at [INSERT]
poly_govern column public.invitation.issued_via [INSERT]
poly_govern column public.invitation.revoked_at [UPDATE]
poly_govern column public.invitation.role [INSERT]
poly_govern column public.invitation.token_hash [INSERT]
poly_govern column public.membership.entity_id [SELECT]
poly_govern column public.membership.role [SELECT UPDATE]
poly_govern column public.membership.user_id [SELECT]
poly_govern column public.notification.kind [INSERT]
poly_govern column public.notification.payload [INSERT]
poly_govern column public.notification.recipient_user_id [INSERT]
poly_govern column public.session.created_at [SELECT]
poly_govern column public.session.id [SELECT]
poly_govern column public.session.recent_auth_at [SELECT UPDATE]
poly_govern column public.session.user_id [SELECT]
poly_govern column public.user.email [SELECT]
poly_govern column public.user.email_verified [SELECT]
poly_govern column public.user.id [SELECT]
poly_govern column public.user.name [SELECT]
poly_govern column public.user.second_step_at [SELECT UPDATE]
poly_govern column public.user.signup_txid [SELECT UPDATE]
poly_govern column public.user.two_factor_enabled [SELECT UPDATE]
poly_govern column public.verification.id [SELECT]
poly_govern column public.verification.value [SELECT]
poly_govern membership granted to poly_migrator [set]
poly_govern routine app.accept_invitations(bytea) [EXECUTE]
poly_govern routine app.arm_hold_cancel(uuid,bytea) [EXECUTE]
poly_govern routine app.audit_membership() [EXECUTE]
poly_govern routine app.begin_step_up(text,bytea) [EXECUTE]
poly_govern routine app.cancel_method_hold(text) [EXECUTE]
poly_govern routine app.check_factor_removal(uuid,text,uuid) [EXECUTE]
poly_govern routine app.claim_invitations(bytea,text) [EXECUTE]
poly_govern routine app.claim_mail() [EXECUTE]
poly_govern routine app.complete_step_up(text,uuid,bigint) [EXECUTE]
poly_govern routine app.confirm_email_challenge(text) [EXECUTE]
poly_govern routine app.consume_passkey_grant() [EXECUTE]
poly_govern routine app.current_session_id() [EXECUTE]
poly_govern routine app.current_user_id() [EXECUTE]
poly_govern routine app.effective_owner_count(uuid) [EXECUTE]
poly_govern routine app.enrol_proof(text) [EXECUTE]
poly_govern routine app.enrolment_grant_live() [EXECUTE]
poly_govern routine app.founder_seat_open(uuid) [EXECUTE]
poly_govern routine app.fresh_sign_in() [EXECUTE]
poly_govern routine app.guard_second_step_lock() [EXECUTE]
poly_govern routine app.guard_second_step_lock_delete() [EXECUTE]
poly_govern routine app.invitation_live(bytea) [EXECUTE]
poly_govern routine app.issue_email_challenge(text) [EXECUTE]
poly_govern routine app.mail_failed(uuid,integer) [EXECUTE]
poly_govern routine app.mail_sent(uuid) [EXECUTE]
poly_govern routine app.method_held(text,uuid) [EXECUTE]
poly_govern routine app.my_second_step() [EXECUTE]
poly_govern routine app.note_codes_replaced() [EXECUTE]
poly_govern routine app.note_password_changed() [EXECUTE]
poly_govern routine app.note_provider_link() [EXECUTE]
poly_govern routine app.note_totp_step(uuid,bigint) [EXECUTE]
poly_govern routine app.own_person_exempt(uuid) [EXECUTE]
poly_govern routine app.owner_transition() [EXECUTE]
poly_govern routine app.provision_person() [EXECUTE]
poly_govern routine app.record_session_sign_in() [EXECUTE]
poly_govern routine app.record_step_up_failure() [EXECUTE]
poly_govern routine app.require_enrolled_inviter() [EXECUTE]
poly_govern routine app.require_second_step_for_role() [EXECUTE]
poly_govern routine app.reset_second_step(text) [EXECUTE]
poly_govern routine app.seat_claimed_invitations() [EXECUTE]
poly_govern routine app.seat_creator() [EXECUTE]
poly_govern routine app.second_step_needed() [EXECUTE]
poly_govern routine app.set_two_factor_enabled(boolean) [EXECUTE]
poly_govern routine app.sign_in_address(text) [EXECUTE]
poly_govern routine app.signup_stamp_cleared() [EXECUTE]
poly_govern routine app.step_up_challenge_hash(uuid) [EXECUTE]
poly_govern routine app.step_up_fresh() [EXECUTE]
poly_govern routine app.step_up_pending_resolved() [EXECUTE]
poly_govern routine app.step_up_spent() [EXECUTE]
poly_govern routine app.sync_second_step() [EXECUTE]
poly_govern routine app.take_recent_auth_stamp(uuid) [EXECUTE]
poly_govern routine app.two_factor_consistent() [EXECUTE]
poly_govern schema app [USAGE]
poly_govern schema public [USAGE]
poly_govern table app.email_challenge [DELETE INSERT SELECT UPDATE]
poly_govern table app.enrolment_grant [DELETE INSERT SELECT UPDATE]
poly_govern table app.mail_outbox [INSERT SELECT UPDATE]
poly_govern table app.method_hold [INSERT SELECT UPDATE]
poly_govern table app.second_step_streak [DELETE INSERT SELECT UPDATE]
poly_govern table app.sign_in_record [INSERT]
poly_govern table app.step_up_challenge [DELETE INSERT SELECT]
poly_govern table app.step_up_pending [DELETE INSERT SELECT]
poly_govern table app.step_up_totp [INSERT SELECT UPDATE]
poly_govern table app.tx_identity [SELECT]
poly_govern table public.audit_event [INSERT]
poly_govern table public.invitation [SELECT]
poly_govern table public.membership [INSERT]
poly_govern table public.passkey [DELETE SELECT]
poly_govern table public.session [DELETE]
poly_govern table public.two_factor [DELETE SELECT]
poly_govern table public.verification [DELETE]
poly_operator routine app.issue_operator_invitation(text,bytea,boolean) [EXECUTE]
poly_operator routine app.reset_second_step(text) [EXECUTE]
poly_operator schema app [USAGE]
poly_worker routine app.arm_hold_cancel(uuid,bytea) [EXECUTE]
poly_worker routine app.claim_mail() [EXECUTE]
poly_worker routine app.current_user_id() [EXECUTE]
poly_worker routine app.enter_job(text,uuid,uuid,bytea) [EXECUTE]
poly_worker routine app.has_role(uuid,text) [EXECUTE]
poly_worker routine app.mail_failed(uuid,integer) [EXECUTE]
poly_worker routine app.mail_sent(uuid) [EXECUTE]
poly_worker routine app.purge_mail_outbox() [EXECUTE]
poly_worker routine app.purge_sign_in_record() [EXECUTE]
poly_worker routine app.purge_tx_identity() [EXECUTE]
poly_worker schema app [USAGE]
poly_worker schema drizzle [USAGE]
poly_worker schema public [USAGE]
poly_worker table app.tx_identity [SELECT]
poly_worker table drizzle.__drizzle_migrations [SELECT]
`.trim().split('\n');
