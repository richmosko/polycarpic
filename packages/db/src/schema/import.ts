// The import tables (ARCH §3.1; POLY-64 ruling §1.1). Tables, columns, constraints and keys only: FORCE ROW LEVEL SECURITY, policies, grants,
// functions and triggers are hand-written in 0038_import_rules.sql. app.job_grant lives in the app schema and no login role holds a privilege on it.
import { sql } from 'drizzle-orm';
import { boolean, check, customType, date, foreignKey, index, integer, jsonb, numeric, pgSchema, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { custodialAccount, ledgerAccount, TEXT_CONTROLS } from './ledger.ts';

/**
 * POLY-196 Addendum 2: the characters cleanBankText removes (packages/import/src/text.ts CONTROLS): TEXT_CONTROLS plus the zero-width
 * characters, U+2028/U+2029, U+2060, U+FEFF and the tag block. Only on bank-category columns, which are written through the cleaner;
 * user-typed ledger text keeps TEXT_CONTROLS (a zero-width joiner in an emoji sequence stays allowed there).
 */
export const BANK_TEXT_CONTROLS = sql.raw(String.raw`'[\x01-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff\U000e0000-\U000e007f]'`);
import { entity } from './tenancy.ts';

const appSchema = pgSchema('app');
const tstz = (name: string) => timestamp(name, { withTimezone: true });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });
// POLY-225 ruling §2 (migration 0062): the derived search text, `simple` configuration. No index of any kind.
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

export const providerConnection = pgTable(
  'provider_connection',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull().references(() => entity.id),
    createdAt: tstz('created_at').defaultNow().notNull(),
    provider: text('provider').notNull(),
    sourceType: text('source_type').notNull(),
    // RC1: the link's user is the marker's, never a parameter; poly_app holds no INSERT on this column.
    linkedByUserId: uuid('linked_by_user_id').notNull().default(sql`app.current_user_id()`),
    linkHealth: text('link_health').notNull().default('ok'),
    enc: bytea('enc'),
    ciphertext: bytea('ciphertext'),
    keyId: text('key_id'),
    algVersion: integer('alg_version'),
    // POLY-194 D1: the tombstone. linked -> unlinking -> unlinked, one way (trigger in 0046); created_xid is hand-written in 0046.
    state: text('state').notNull().default('linked'),
    unlinkedAt: tstz('unlinked_at'),
  },
  (t) => [
    foreignKey({ name: 'provider_connection_linked_by_user_id_fkey', columns: [t.linkedByUserId], foreignColumns: [user.id] }),
    unique('provider_connection_entity_id_id_key').on(t.entityId, t.id),
    check('provider_connection_provider_check', sql`${t.provider} ~ '^[a-z][a-z0-9-]{0,31}$'`),
    check('provider_connection_source_type_check', sql`${t.sourceType} IN ('aggregator','broker_api','file','manual')`),
    check('provider_connection_link_health_check', sql`${t.linkHealth} IN ('ok','token_expired','principal_invalid','stale','key_unavailable')`),
    check(
      'provider_connection_credential_check',
      sql`(${t.enc} IS NULL) = (${t.ciphertext} IS NULL) AND (${t.enc} IS NULL) = (${t.keyId} IS NULL) AND (${t.enc} IS NULL) = (${t.algVersion} IS NULL)`,
    ),
    check('provider_connection_no_credential_check', sql`(${t.sourceType} NOT IN ('file','manual') AND ${t.provider} <> 'fake' AND ${t.provider} !~ '^fake-') OR ${t.enc} IS NULL`),
    check('provider_connection_state_check', sql`${t.state} IN ('linked','unlinking','unlinked')`),
    check('provider_connection_unlinked_check', sql`(${t.state} = 'unlinked') = (${t.unlinkedAt} IS NOT NULL) AND (${t.state} <> 'unlinked' OR ${t.enc} IS NULL)`),
  ],
).enableRLS();

export const providerAccount = pgTable(
  'provider_account',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    providerAccountRef: text('provider_account_ref').notNull(),
    name: text('name').notNull(),
    numberMask: text('number_mask'),
    // POLY-204: not tracked until the user chooses (the map sets it).
    tracked: boolean('tracked').notNull().default(false),
    custodialAccountId: uuid('custodial_account_id'),
    // POLY-253 (migration 0064): the account type and institution the provider sent, both untrusted and bounded; the feed start the first import reads from.
    accountType: text('account_type'),
    institutionName: text('institution_name'),
    firstImportFrom: date('first_import_from'),
  },
  (t) => [
    foreignKey({ name: 'provider_account_connection_fk', columns: [t.entityId, t.connectionId], foreignColumns: [providerConnection.entityId, providerConnection.id] }).onDelete('cascade'),
    foreignKey({ name: 'provider_account_custodial_fk', columns: [t.entityId, t.custodialAccountId], foreignColumns: [custodialAccount.entityId, custodialAccount.id] }),
    unique('provider_account_connection_id_ref_key').on(t.connectionId, t.providerAccountRef),
    unique('provider_account_entity_id_connection_id_id_key').on(t.entityId, t.connectionId, t.id),
    check('provider_account_ref_check', sql`char_length(${t.providerAccountRef}) BETWEEN 1 AND 200`),
    check('provider_account_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('provider_account_number_mask_check', sql`${t.numberMask} ~ '^[0-9A-Z]{4}$'`),
    check('provider_account_account_type_check', sql`${t.accountType} IN ('checking','savings','brokerage','crypto_wallet','credit_card')`),
    check('provider_account_institution_name_check', sql`char_length(${t.institutionName}) BETWEEN 1 AND 80 AND ${t.institutionName} = btrim(${t.institutionName}) AND ${t.institutionName} !~ ${TEXT_CONTROLS}`),
  ],
).enableRLS();

export const importBatch = pgTable(
  'import_batch',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    status: text('status').notNull(),
    startedAt: tstz('started_at').defaultNow().notNull(),
    finishedAt: tstz('finished_at'),
    rangeFrom: date('range_from', { mode: 'string' }).notNull(),
    rangeTo: date('range_to', { mode: 'string' }).notNull(),
    inserted: integer('inserted').notNull().default(0),
    duplicate: integer('duplicate').notNull().default(0),
    // POLY-196 §3: why a run failed, and for a row refusal how many rows the writer refused. Both NULL unless the batch failed.
    failureCode: text('failure_code'),
    failureRows: integer('failure_rows'),
  },
  (t) => [
    foreignKey({ name: 'import_batch_connection_fk', columns: [t.entityId, t.connectionId], foreignColumns: [providerConnection.entityId, providerConnection.id] }),
    unique('import_batch_entity_id_connection_id_id_key').on(t.entityId, t.connectionId, t.id),
    check('import_batch_status_check', sql`${t.status} IN ('running','done','failed')`),
    check('import_batch_counts_check', sql`${t.inserted} >= 0 AND ${t.duplicate} >= 0`),
    check('import_batch_failure_check', sql`(${t.status} = 'failed') = (${t.failureCode} IS NOT NULL)`),
    check(
      'import_batch_failure_code_check',
      sql`${t.failureCode} IN ('parser_unavailable','parser_timeout','parser_crashed','parse_failed','input_too_large','answer_too_large','too_many_rows','answer_invalid','row_shape','row_field','row_range','row_account','row_duplicate','run_timeout','internal','unrecorded')`,
    ),
    check(
      'import_batch_failure_rows_check',
      sql`CASE WHEN ${t.failureCode} IN ('row_shape','row_field','row_range','row_account','row_duplicate') THEN ${t.failureRows} IS NOT NULL AND ${t.failureRows} >= 1 ELSE ${t.failureRows} IS NULL END`,
    ),
    // POLY-204: the due read's last runs per connection.
    index('import_batch_connection_started_idx').on(t.connectionId, t.startedAt.desc().nullsFirst()),
  ],
).enableRLS();

export const rawTransaction = pgTable(
  'raw_transaction',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    batchId: uuid('batch_id').notNull(),
    providerAccountId: uuid('provider_account_id').notNull(),
    postedDate: date('posted_date', { mode: 'string' }).notNull(),
    amount: numeric('amount', { precision: 20, scale: 4, mode: 'string' }).notNull(),
    currency: text('currency').notNull(),
    payee: text('payee').notNull(),
    // POLY-65 ruling §1, §7: the bank's own category text, kept outside the dedup hash.
    providerCategory: text('provider_category'),
    memo: text('memo'),
    providerTxnId: text('provider_txn_id'),
    dedupHash: bytea('dedup_hash').notNull(),
    status: text('status').notNull().default('unposted'),
    // POLY-225 ruling §2: the payee's search text (migration 0062).
    payeeSearch: tsvector('payee_search').generatedAlwaysAs(sql`to_tsvector('simple'::regconfig, payee)`),
  },
  (t) => [
    foreignKey({ name: 'raw_transaction_account_fk', columns: [t.entityId, t.connectionId, t.providerAccountId], foreignColumns: [providerAccount.entityId, providerAccount.connectionId, providerAccount.id] }),
    foreignKey({ name: 'raw_transaction_batch_fk', columns: [t.entityId, t.connectionId, t.batchId], foreignColumns: [importBatch.entityId, importBatch.connectionId, importBatch.id] }),
    unique('raw_transaction_entity_id_dedup_hash_key').on(t.entityId, t.dedupHash),
    unique('raw_transaction_entity_id_id_key').on(t.entityId, t.id),
    index('raw_transaction_batch_idx').on(t.entityId, t.batchId),
    // POLY-225 ruling §2 step 4: Not posted yet, newest first.
    index('raw_transaction_unposted_idx').on(t.entityId, t.postedDate.desc().nullsFirst()).where(sql`status = 'unposted'`),
    check('raw_transaction_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('raw_transaction_amount_nan_check', sql`${t.amount} <> 'NaN'`),
    check('raw_transaction_posted_date_check', sql`isfinite(${t.postedDate})`),
    check('raw_transaction_payee_check', sql`char_length(${t.payee}) <= 200`),
    check('raw_transaction_provider_category_check', sql`char_length(${t.providerCategory}) BETWEEN 1 AND 100`),
    check('raw_transaction_provider_category_text_check', sql`${t.providerCategory} !~ ${BANK_TEXT_CONTROLS}`),
    check('raw_transaction_memo_check', sql`char_length(${t.memo}) <= 500`),
    check('raw_transaction_provider_txn_id_check', sql`char_length(${t.providerTxnId}) <= 200`),
    check('raw_transaction_dedup_hash_check', sql`octet_length(${t.dedupHash}) = 32`),
    check('raw_transaction_status_check', sql`${t.status} IN ('unposted','posted')`),
  ],
).enableRLS();

export const rawTransactionPayload = pgTable(
  'raw_transaction_payload',
  {
    rawTransactionId: uuid('raw_transaction_id').primaryKey(),
    entityId: uuid('entity_id').notNull(),
    payload: jsonb('payload').notNull(),
  },
  (t) => [
    foreignKey({ name: 'raw_transaction_payload_raw_fk', columns: [t.entityId, t.rawTransactionId], foreignColumns: [rawTransaction.entityId, rawTransaction.id] }),
    check('raw_transaction_payload_size_check', sql`pg_column_size(${t.payload}) <= 65536`),
  ],
).enableRLS();

// K4, K8, D2: one grant per connection this loop. No login role holds a privilege; the definers' owner reads and writes it.
export const jobGrant = appSchema.table(
  'job_grant',
  {
    connectionId: uuid('connection_id').primaryKey(),
    entityId: uuid('entity_id').notNull(),
    jobs: text('jobs').array().notNull(),
    grantHash: bytea('grant_hash').notNull(),
    enc: bytea('enc').notNull(),
    ciphertext: bytea('ciphertext').notNull(),
    keyId: text('key_id').notNull(),
    algVersion: integer('alg_version').notNull(),
    createdAt: tstz('created_at').defaultNow().notNull(),
    revokedAt: tstz('revoked_at'),
  },
  (t) => [
    foreignKey({ name: 'job_grant_connection_fk', columns: [t.entityId, t.connectionId], foreignColumns: [providerConnection.entityId, providerConnection.id] }).onDelete('cascade'),
    check('job_grant_hash_check', sql`octet_length(${t.grantHash}) = 32`),
  ],
).enableRLS();

// POLY-194 §1.1: the request channel a worker job answers. Only `revoke` has a writer in POLY-194; `sync` is POLY-204's. Forced RLS, grants and the
// no-truncate trigger are hand-written in 0046; no login role holds a privilege.
export const connectionRequest = appSchema.table(
  'connection_request',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    kind: text('kind').notNull(),
    requestedByUserId: uuid('requested_by_user_id').notNull(),
    requestedAt: tstz('requested_at').defaultNow().notNull(),
    doneAt: tstz('done_at'),
  },
  (t) => [
    foreignKey({ name: 'connection_request_connection_fk', columns: [t.entityId, t.connectionId], foreignColumns: [providerConnection.entityId, providerConnection.id] }),
    foreignKey({ name: 'connection_request_requested_by_fkey', columns: [t.requestedByUserId], foreignColumns: [user.id] }),
    check('connection_request_kind_check', sql`${t.kind} IN ('revoke','sync')`),
    uniqueIndex('connection_request_open_key').on(t.connectionId, t.kind).where(sql`${t.doneAt} IS NULL`),
  ],
).enableRLS();

// POLY-65 ruling §1, Addendum 2: the entity's own mapping of a bank category to an account. The surrogate id is what the audit log names.
export const providerCategoryMap = pgTable(
  'provider_category_map',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull().references(() => entity.id),
    provider: text('provider').notNull(),
    providerCategory: text('provider_category').notNull(),
    accountId: uuid('account_id').notNull(),
    version: integer('version').notNull().default(1),
    // Forced by a stamp trigger, as for rule.
    createdBy: uuid('created_by').notNull(),
    createdAt: tstz('created_at').defaultNow().notNull(),
    updatedAt: tstz('updated_at').defaultNow().notNull(),
  },
  (t) => [
    unique('provider_category_map_entity_provider_category_key').on(t.entityId, t.provider, t.providerCategory),
    foreignKey({ name: 'provider_category_map_account_fk', columns: [t.entityId, t.accountId], foreignColumns: [ledgerAccount.entityId, ledgerAccount.id] }),
    check('provider_category_map_provider_check', sql`${t.provider} ~ '^[a-z][a-z0-9-]{0,31}$'`),
    check('provider_category_map_category_check', sql`char_length(${t.providerCategory}) BETWEEN 1 AND 100`),
    check('provider_category_map_category_text_check', sql`${t.providerCategory} !~ ${BANK_TEXT_CONTROLS}`),
    check('provider_category_map_version_check', sql`${t.version} >= 1`),
  ],
).enableRLS();

// POLY-204 ruling §3: an entity's import schedule. Choices only: an entity with no row runs on '6h'. Rules, audit and write_seq in 0065.
export const entityImportSettings = pgTable(
  'entity_import_settings',
  {
    entityId: uuid('entity_id').primaryKey().references(() => entity.id),
    schedule: text('schedule').notNull(),
    updatedAt: tstz('updated_at').defaultNow().notNull(),
  },
  (t) => [check('entity_import_settings_schedule_check', sql`${t.schedule} IN ('6h','12h','daily','off')`)],
).enableRLS();

// POLY-220 ruling §3.1: one row per version of one custodial feed range. Insert-only; app.guard_feed_range() and the definers in
// 0055_custodial_feeds.sql are the only writers. The view custodial_feed_current is hand-written there.
export const custodialFeedRange = pgTable(
  'custodial_feed_range',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    custodialAccountId: uuid('custodial_account_id').notNull(),
    feedId: uuid('feed_id').notNull(),
    supersedesId: uuid('supersedes_id'),
    kind: text('kind').notNull(),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    endsOn: date('ends_on', { mode: 'string' }),
    movedFrom: date('moved_from', { mode: 'string' }),
    connectionId: uuid('connection_id'),
    providerAccountId: uuid('provider_account_id'),
    reason: text('reason'),
    actorUserId: uuid('actor_user_id'),
    createdAt: tstz('created_at').defaultNow().notNull(),
  },
  (t) => [
    unique('custodial_feed_range_entity_id_id_key').on(t.entityId, t.id),
    unique('custodial_feed_range_supersedes_key').on(t.supersedesId),
    foreignKey({ name: 'custodial_feed_range_custodial_fk', columns: [t.entityId, t.custodialAccountId], foreignColumns: [custodialAccount.entityId, custodialAccount.id] }),
    foreignKey({ name: 'custodial_feed_range_supersedes_fk', columns: [t.entityId, t.supersedesId], foreignColumns: [t.entityId, t.id] }),
    foreignKey({ name: 'custodial_feed_range_provider_fk', columns: [t.entityId, t.connectionId, t.providerAccountId], foreignColumns: [providerAccount.entityId, providerAccount.connectionId, providerAccount.id] }),
    index('custodial_feed_range_account_idx').on(t.entityId, t.custodialAccountId),
    check('custodial_feed_range_kind_check', sql`${t.kind} IN ('backfilled', 'started', 'moved', 'ended')`),
    check('custodial_feed_range_dates_check', sql`${t.endsOn} IS NULL OR ${t.endsOn} >= ${t.startsOn}`),
    check('custodial_feed_range_provider_pair_check', sql`(${t.connectionId} IS NULL) = (${t.providerAccountId} IS NULL)`),
    check('custodial_feed_range_reason_check', sql`${t.reason} IS NULL OR char_length(${t.reason}) BETWEEN 1 AND 500`),
    check('custodial_feed_range_moved_reason_check', sql`${t.kind} <> 'moved' OR ${t.reason} IS NOT NULL`),
    check('custodial_feed_range_actor_check', sql`(${t.kind} = 'backfilled') = (${t.actorUserId} IS NULL)`),
    check('custodial_feed_range_moved_from_check', sql`(${t.kind} = 'moved') = (${t.movedFrom} IS NOT NULL)`),
  ],
).enableRLS();
