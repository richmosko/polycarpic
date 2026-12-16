// The tenancy core (ARCH §3.1; POLY-62 ruling R2). Tables, columns, constraints and indexes only: policies, functions,
// triggers, FORCE ROW LEVEL SECURITY and grants are hand-written in 0003_tenancy_rules.sql, because they reference
// functions that need these tables first. Every key is a uuid with a database default (SECURITY C-18).
import { sql } from 'drizzle-orm';
import { check, customType, index, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
// POLY-209 ruling §1.4: entity.chart_template names a template. A cycle with ledger.ts; the reference is lazy, so the order of evaluation does not matter.
import { chartTemplate } from './ledger.ts';

const tstz = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => tstz('created_at').defaultNow().notNull();
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

export const entityType = pgTable(
  'entity_type',
  {
    id: id(),
    createdAt: createdAt(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    systemKey: text('system_key').unique(),
    ownerUserId: uuid('owner_user_id').references(() => user.id),
  },
  (t) => [
    check('entity_type_kind_check', sql`${t.kind} IN ('base','parent')`),
    check('entity_type_system_key_check', sql`${t.systemKey} IN ('person','trust','business','household','holding')`),
    check('entity_type_owner_check', sql`(${t.systemKey} IS NULL) = (${t.ownerUserId} IS NOT NULL)`),
  ],
).enableRLS();

export const entity = pgTable(
  'entity',
  {
    id: id(),
    createdAt: createdAt(),
    typeId: uuid('type_id').references(() => entityType.id),
    name: text('name'),
    taxClassification: text('tax_classification'),
    selfUserId: uuid('self_user_id').unique().references(() => user.id),
    purgedAt: tstz('purged_at'),
    // POLY-90 (R1): no login role holds INSERT or UPDATE on the column, so the default (the creator) is all a runtime role can write.
    foundingOwnerUserId: uuid('founding_owner_user_id').default(sql`app.current_user_id()`).references(() => user.id),
    // POLY-209 ruling §1.4: the template chosen at creation; NULL means the type's template. Written once, on INSERT (no role holds UPDATE).
    chartTemplate: text('chart_template').references(() => chartTemplate.key),
  },
  (t) => [
    check(
      'entity_tombstone_check',
      sql`(${t.purgedAt} IS NULL) = (${t.name} IS NOT NULL AND ${t.typeId} IS NOT NULL AND ${t.taxClassification} IS NOT NULL)`,
    ),
    // A live entity has a founder and a purged one has none; a Person's founder is its own user.
    check('entity_founder_tombstone_check', sql`(${t.purgedAt} IS NULL) = (${t.foundingOwnerUserId} IS NOT NULL)`),
    check('entity_person_founder_check', sql`${t.selfUserId} IS NULL OR ${t.foundingOwnerUserId} = ${t.selfUserId}`),
    check(
      'entity_tax_classification_check',
      sql`${t.taxClassification} IN ('individual','trust_grantor','trust_non_grantor','business_pass_through','business_c_corp','parent_joint_filers','parent_pass_through')`,
    ),
    check('chart_template_not_base', sql`${t.chartTemplate} IS NULL OR ${t.chartTemplate} <> 'base'`),
  ],
).enableRLS();

export const membership = pgTable(
  'membership',
  {
    id: id(),
    createdAt: createdAt(),
    entityId: uuid('entity_id').notNull().references(() => entity.id),
    userId: uuid('user_id').notNull().references(() => user.id),
    role: text('role').notNull(),
  },
  (t) => [
    unique('membership_entity_user_unique').on(t.entityId, t.userId),
    index('membership_user_id_idx').on(t.userId),
    check('membership_role_check', sql`${t.role} IN ('viewer','manager','owner')`),
  ],
).enableRLS();

export const invitation = pgTable(
  'invitation',
  {
    id: id(),
    createdAt: createdAt(),
    entityId: uuid('entity_id').references(() => entity.id),
    email: text('email').notNull(),
    role: text('role').notNull(),
    inviterUserId: uuid('inviter_user_id').references(() => user.id),
    // NULL until the worker arms the row at send time (POLY-174 R1): such a row is never live, claimable or shown to the invitee.
    tokenHash: bytea('token_hash').unique(),
    expiresAt: tstz('expires_at').notNull(),
    acceptedAt: tstz('accepted_at'),
    revokedAt: tstz('revoked_at'),
    // POLY-87 (R1): a claim binds the invitation to one user, which makes it single use.
    claimedUserId: uuid('claimed_user_id').references(() => user.id),
    claimedAt: tstz('claimed_at'),
    // POLY-142 (R1): who issued the row. poly_app's INSERT grant omits it, so an owner-issued row is always 'owner'.
    issuedVia: text('issued_via').notNull().default('owner'),
    // POLY-174 (R1): consent is not the claim; each end of a row, and each reason for one, is recorded and set once (0031).
    consentedAt: tstz('consented_at'),
    declinedAt: tstz('declined_at'),
    revokedReason: text('revoked_reason'),
    // The seated member an offer is for.
    offerUserId: uuid('offer_user_id').references(() => user.id),
    // The account this row's token created: what the new-account cap counts.
    signupUserId: uuid('signup_user_id').references(() => user.id),
    // The first sign-up refused at the new-account cap ("Couldn't join").
    capRefusedAt: tstz('cap_refused_at'),
  },
  (t) => [
    check('invitation_issued_via_check', sql`${t.issuedVia} IN ('owner','operator','bootstrap')`),
    check(
      'invitation_operator_shape_check',
      sql`${t.issuedVia} = 'owner' OR (${t.entityId} IS NULL AND ${t.inviterUserId} IS NULL AND ${t.role} = 'viewer')`,
    ),
    check('invitation_role_check', sql`${t.role} IN ('viewer','manager','owner')`),
    check('invitation_token_hash_len_check', sql`octet_length(${t.tokenHash}) = 32`),
    check('invitation_claim_pair_check', sql`(${t.claimedUserId} IS NULL) = (${t.claimedAt} IS NULL)`),
    check('invitation_accepted_claimed_check', sql`${t.acceptedAt} IS NULL OR ${t.claimedAt} IS NOT NULL`),
    check('invitation_consented_claimed_check', sql`${t.consentedAt} IS NULL OR ${t.claimedAt} IS NOT NULL`),
    check('invitation_revoked_reason_check', sql`${t.revokedReason} IN ('withdrawn','replaced','owner_transition')`),
    check('invitation_one_end', sql`pg_catalog.num_nonnulls(${t.acceptedAt}, ${t.revokedAt}, ${t.declinedAt}) <= 1`),
    index('invitation_live_email_idx').on(sql`lower(${t.email})`).where(sql`${t.claimedAt} IS NULL AND ${t.revokedAt} IS NULL`),
  ],
).enableRLS();

export const notification = pgTable(
  'notification',
  {
    id: id(),
    createdAt: createdAt(),
    entityId: uuid('entity_id').references(() => entity.id),
    recipientUserId: uuid('recipient_user_id').notNull().references(() => user.id),
    kind: text('kind').notNull(),
    payload: jsonb('payload').notNull().default(sql`'{}'::jsonb`),
    readAt: tstz('read_at'),
  },
  (t) => [index('notification_recipient_idx').on(t.recipientUserId)],
).enableRLS();

export const auditEvent = pgTable(
  'audit_event',
  {
    id: id(),
    createdAt: createdAt(),
    entityId: uuid('entity_id').references(() => entity.id),
    actorUserId: uuid('actor_user_id'),
    actor: text('actor').notNull(),
    kind: text('kind').notNull(),
    subjectUserId: uuid('subject_user_id'),
    payload: jsonb('payload').notNull().default(sql`'{}'::jsonb`),
  },
  (t) => [index('audit_event_entity_idx').on(t.entityId), index('audit_event_subject_kind_idx').on(t.subjectUserId, t.kind, t.createdAt)],
).enableRLS();
