// The ledger tables (ARCH §3.1, §3.2; POLY-107 ruling §1, §2.1). Tables, columns, constraints and keys only: FORCE ROW LEVEL SECURITY,
// policies, grants, functions and triggers are hand-written in 0034_ledger_rules.sql, because the functions need these tables first.
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, customType, date, foreignKey, index, integer, numeric, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { entity, entityType } from './tenancy.ts';

const tstz = (name: string) => timestamp(name, { withTimezone: true });
// POLY-191 D31: the control and bidirectional-control characters no stored text takes. A literal, not a parameter: a CHECK takes no parameter.
// Written as regex escapes, so this source file holds none of the characters.
export const TEXT_CONTROLS = sql.raw(String.raw`'[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]'`);
const xid8 = customType<{ data: string }>({ dataType: () => 'xid8' });
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
// POLY-225 ruling §2 (migration 0062): the derived search text, `simple` configuration, recomputed by Postgres on every write. No index of any kind.
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

// POLY-108 (arch-ruling §1.1): a bank, brokerage or card account. No provider column (POLY-64's provider_account carries the mapping), and the
// mask is the last four characters only, never a number.
export const custodialAccount = pgTable(
  'custodial_account',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull().references(() => entity.id),
    createdAt: tstz('created_at').defaultNow().notNull(),
    name: text('name').notNull(),
    institution: text('institution').notNull(),
    accountType: text('account_type').notNull(),
    numberMask: text('number_mask'),
    currency: text('currency').notNull().default('USD'),
  },
  (t) => [
    unique('custodial_account_entity_id_id_key').on(t.entityId, t.id),
    check('custodial_account_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('custodial_account_institution_check', sql`char_length(${t.institution}) BETWEEN 1 AND 80`),
    check('custodial_account_account_type_check', sql`${t.accountType} IN ('checking','savings','brokerage','crypto_wallet','credit_card','tax_authority')`),
    check('custodial_account_number_mask_check', sql`${t.numberMask} ~ '^[0-9A-Z]{4}$'`),
    check('custodial_account_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
).enableRLS();

// POLY-65 ruling §1, §4, §5: tax-treatment tags and chart templates are system-owned data, changed by migration alone. The tag FK from
// ledger_account, the number-form CHECK, the partial indexes and the grants are hand-written in 0050_chart_rules.sql (they need the seed first).
export const taxTag = pgTable(
  'tax_tag',
  {
    code: text('code').primaryKey(),
    chartGroup: text('chart_group').notNull(),
  },
  (t) => [
    check('tax_tag_code_check', sql`${t.code} ~ '^[a-z][a-z0-9_]{1,39}$'`),
    check('tax_tag_chart_group_check', sql`${t.chartGroup} IN ('income','investment_expense','deductible_expense','living_expense')`),
  ],
).enableRLS();

export const chartTemplate = pgTable('chart_template', { key: text('key').primaryKey() }, (t) => [
  check('chart_template_key_check', sql`${t.key} ~ '^[a-z][a-z0-9_]{1,39}$'`),
]).enableRLS();

export const chartTemplateAccount = pgTable(
  'chart_template_account',
  {
    templateKey: text('template_key').notNull().references(() => chartTemplate.key),
    number: text('number').notNull(),
    name: text('name').notNull(),
    parentNumber: text('parent_number'),
    class: text('class').notNull(),
    normalSide: text('normal_side').notNull(),
    natureClass: text('nature_class'),
    taxTag: text('tax_tag').references(() => taxTag.code),
    systemKey: text('system_key'),
    // POLY-215 ruling §2.1: a contra row takes the side opposite its class; the side check below binds the two.
    contra: boolean('contra').default(false).notNull(),
  },
  (t) => [
    unique('chart_template_account_template_key_number_key').on(t.templateKey, t.number),
    check('chart_template_account_class_check', sql`${t.class} IN ('asset','liability','equity','income','expense')`),
    check('chart_template_account_normal_side_check', sql`${t.normalSide} IN ('debit','credit')`),
    check('chart_template_account_template_key_check', sql`${t.templateKey} ~ '^[a-z][a-z0-9_]{1,39}$'`),
    check('chart_template_account_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check('chart_template_account_side_check', sql`${t.normalSide} = CASE WHEN (${t.class} IN ('asset','expense')) <> ${t.contra} THEN 'debit' ELSE 'credit' END`),
  ],
).enableRLS();

export const chartTemplateForType = pgTable('chart_template_for_type', {
  systemKey: text('system_key').primaryKey().references(() => entityType.systemKey),
  templateKey: text('template_key').notNull().references(() => chartTemplate.key),
}).enableRLS();

export const ledgerAccount = pgTable(
  'ledger_account',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull().references(() => entity.id),
    createdAt: tstz('created_at').defaultNow().notNull(),
    number: text('number').notNull(),
    name: text('name').notNull(),
    parentId: uuid('parent_id'),
    class: text('class').notNull(),
    normalSide: text('normal_side').notNull(),
    currency: text('currency').notNull(),
    natureClass: text('nature_class'),
    custodialAccountId: uuid('custodial_account_id'),
    taxTag: text('tax_tag'),
    // POLY-65 ruling §1: a seeded account's stable handle, set at INSERT by the seed and the migration alone. Code finds seeded accounts by it, never by digits.
    systemKey: text('system_key'),
    // POLY-210 ruling §1, §4: null means active. Written only through the ledger_account_45_lifecycle trigger (0052), which stamps statement_timestamp().
    inactiveAt: tstz('inactive_at'),
    // POLY-215 ruling §1, §2: the normal side is the class's side, flipped when contra. Changed only through ledger_account_46_contra (0059).
    contra: boolean('contra').default(false).notNull(),
  },
  (t) => [
    unique('ledger_account_entity_id_id_key').on(t.entityId, t.id),
    unique('ledger_account_entity_id_number_key').on(t.entityId, t.number),
    foreignKey({ name: 'ledger_account_parent_fk', columns: [t.entityId, t.parentId], foreignColumns: [t.entityId, t.id] }),
    check('ledger_account_number_check', sql`char_length(${t.number}) BETWEEN 1 AND 20`),
    // POLY-65: the chart's number form, 1000 to 7999 with -NNN suffixes (0050; the length check above stays as the outer bound).
    check('ledger_account_number_form_check', sql`${t.number} ~ '^[1-7][0-9]{3}(-[0-9]{3})*$'`),
    check('ledger_account_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check('ledger_account_class_check', sql`${t.class} IN ('asset','liability','equity','income','expense')`),
    check('ledger_account_normal_side_check', sql`${t.normalSide} IN ('debit','credit')`),
    check('ledger_account_side_check', sql`${t.normalSide} = CASE WHEN (${t.class} IN ('asset','expense')) <> ${t.contra} THEN 'debit' ELSE 'credit' END`),
    check('ledger_account_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    foreignKey({ name: 'ledger_account_custodial_fk', columns: [t.entityId, t.custodialAccountId], foreignColumns: [custodialAccount.entityId, custodialAccount.id] }),
    check('ledger_account_nature_class_check', sql`${t.natureClass} IN ('cash','fixed_income','marketable','alternative')`),
    check('ledger_account_nature_asset_check', sql`${t.natureClass} IS NULL OR ${t.class} = 'asset'`),
    unique('ledger_account_entity_id_system_key_key').on(t.entityId, t.systemKey),
    uniqueIndex('ledger_account_custodial_nature_key').on(t.custodialAccountId, t.natureClass).where(sql`${t.custodialAccountId} IS NOT NULL AND ${t.natureClass} IS NOT NULL`),
    // POLY-210 K10: narrowed to the nature parents (a system_key), so a hand-added nature account (cash on hand) is not blocked.
    uniqueIndex('ledger_account_entity_nature_key').on(t.entityId, t.natureClass).where(sql`${t.custodialAccountId} IS NULL AND ${t.natureClass} IS NOT NULL AND ${t.systemKey} IS NOT NULL`),
  ],
).enableRLS();

export const entityJournalCounter = pgTable(
  'entity_journal_counter',
  {
    entityId: uuid('entity_id').primaryKey().references(() => entity.id),
    lastNumber: bigint('last_number', { mode: 'bigint' }).notNull().default(sql`0`),
    // POLY-109: the chain head. head_number 0 holds the entity's seed (packages/ledger/chain/ENCODING.md).
    headNumber: bigint('head_number', { mode: 'bigint' }).notNull().default(sql`0`),
    headHash: bytea('head_hash').notNull(),
  },
  (t) => [
    check('entity_journal_counter_last_number_check', sql`${t.lastNumber} >= 0`),
    check('entity_journal_counter_head_number_check', sql`${t.headNumber} >= 0`),
    check('entity_journal_counter_head_hash_check', sql`octet_length(${t.headHash}) = 32`),
  ],
).enableRLS();

export const journalEntry = pgTable(
  'journal_entry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull().references(() => entity.id),
    journalNumber: bigint('journal_number', { mode: 'bigint' }).notNull(),
    postingDate: date('posting_date', { mode: 'string' }).notNull(),
    description: text('description').notNull(),
    actorKind: text('actor_kind').notNull(),
    actorId: uuid('actor_id').notNull().references(() => user.id),
    reversesEntryId: uuid('reverses_entry_id'),
    replacesEntryId: uuid('replaces_entry_id'),
    sourceRef: text('source_ref'),
    createdTxid: xid8('created_txid').notNull(),
    createdAt: tstz('created_at').defaultNow().notNull(),
    descriptionSearch: tsvector('description_search').generatedAlwaysAs(sql`to_tsvector('simple'::regconfig, description)`),
  },
  (t) => [
    unique('journal_entry_entity_id_journal_number_key').on(t.entityId, t.journalNumber),
    unique('journal_entry_entity_id_id_key').on(t.entityId, t.id),
    unique('journal_entry_reverses_entry_id_key').on(t.reversesEntryId),
    // POLY-222 §2.1 (migration 0057): an `import` original may have several successors (an ungroup); every other replacement stays one to one.
    uniqueIndex('journal_entry_replaces_entry_id_key').on(t.replacesEntryId).where(sql`${t.sourceRef} IS DISTINCT FROM 'import'`),
    foreignKey({ name: 'journal_entry_reverses_fk', columns: [t.entityId, t.reversesEntryId], foreignColumns: [t.entityId, t.id] }),
    foreignKey({ name: 'journal_entry_replaces_fk', columns: [t.entityId, t.replacesEntryId], foreignColumns: [t.entityId, t.id] }),
    check('journal_entry_journal_number_check', sql`${t.journalNumber} >= 1`),
    check('journal_entry_posting_date_check', sql`isfinite(${t.postingDate})`),
    check('journal_entry_description_check', sql`char_length(${t.description}) <= 500`),
    check('journal_entry_description_text_check', sql`${t.description} !~ ${TEXT_CONTROLS}`),
    check('journal_entry_actor_kind_check', sql`${t.actorKind} IN ('user','rule','system')`),
    check('journal_entry_source_ref_check', sql`char_length(${t.sourceRef}) <= 200`),
    check('journal_entry_one_link_check', sql`num_nonnulls(${t.reversesEntryId}, ${t.replacesEntryId}) <= 1`),
    // POLY-216 §2 / SC1: created NOT VALID by migration 0054 (older unmarked rows stay); never NULL.
    check('journal_entry_marked', sql`CASE WHEN ${t.reversesEntryId} IS NULL THEN ${t.sourceRef} IS NOT NULL AND ${t.sourceRef} IN ('import', 'manual', 'opening', 'adjustment') ELSE ${t.sourceRef} IS NULL END`),
    check('journal_entry_not_self_check',sql`${t.reversesEntryId} <> ${t.id} AND ${t.replacesEntryId} <> ${t.id}`),
  ],
).enableRLS();

export const journalLine = pgTable(
  'journal_line',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryId: uuid('entry_id').notNull(),
    entityId: uuid('entity_id').notNull(),
    lineNo: integer('line_no').notNull(),
    accountId: uuid('account_id').notNull(),
    currency: text('currency').notNull(),
    nativeAmount: numeric('native_amount', { precision: 20, scale: 4, mode: 'string' }).notNull(),
    baseAmount: numeric('base_amount', { precision: 20, scale: 4, mode: 'string' }).notNull(),
    fxRate: numeric('fx_rate', { precision: 20, scale: 10, mode: 'string' }),
    memo: text('memo'),
    memoSearch: tsvector('memo_search').generatedAlwaysAs(sql`to_tsvector('simple'::regconfig, memo)`),
  },
  (t) => [
    unique('journal_line_entry_id_line_no_key').on(t.entryId, t.lineNo),
    foreignKey({ name: 'journal_line_entry_fk', columns: [t.entityId, t.entryId], foreignColumns: [journalEntry.entityId, journalEntry.id] }),
    foreignKey({ name: 'journal_line_account_fk', columns: [t.entityId, t.accountId], foreignColumns: [ledgerAccount.entityId, ledgerAccount.id] }),
    index('journal_line_account_idx').on(t.entityId, t.accountId),
    check('journal_line_line_no_check', sql`${t.lineNo} BETWEEN 1 AND 500`),
    check('journal_line_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check('journal_line_native_amount_nan_check', sql`${t.nativeAmount} <> 'NaN'`),
    check('journal_line_native_amount_nonzero_check', sql`${t.nativeAmount} <> 0`),
    check('journal_line_base_amount_nan_check', sql`${t.baseAmount} <> 'NaN'`),
    check('journal_line_fx_rate_check', sql`${t.fxRate} > 0 AND ${t.fxRate} <> 'NaN'`),
    check('journal_line_memo_check', sql`char_length(${t.memo}) <= 500`),
    check('journal_line_memo_text_check', sql`${t.memo} !~ ${TEXT_CONTROLS}`),
  ],
).enableRLS();

// POLY-109: one link per posted entry, written at commit by app.chain_entry() alone. No column has a default.
export const journalChain = pgTable(
  'journal_chain',
  {
    entityId: uuid('entity_id').notNull().references(() => entity.id),
    journalNumber: bigint('journal_number', { mode: 'bigint' }).notNull(),
    entryId: uuid('entry_id').primaryKey(),
    prevHash: bytea('prev_hash').notNull(),
    entryHash: bytea('entry_hash').notNull(),
    algVersion: smallint('alg_version').notNull(),
  },
  (t) => [
    unique('journal_chain_entity_number_key').on(t.entityId, t.journalNumber),
    foreignKey({ name: 'journal_chain_entry_fk', columns: [t.entityId, t.entryId], foreignColumns: [journalEntry.entityId, journalEntry.id] }),
    check('journal_chain_journal_number_check', sql`${t.journalNumber} >= 1`),
    check('journal_chain_prev_hash_check', sql`octet_length(${t.prevHash}) = 32`),
    check('journal_chain_entry_hash_check', sql`octet_length(${t.entryHash}) = 32`),
    // POLY-223 §2.5 (migration 0058): version 2 from the cut-over on; a row claiming 1 is refused by journal_chain_10_version.
    check('journal_chain_alg_version_check', sql`${t.algVersion} IN (1, 2)`),
  ],
).enableRLS();

// POLY-223 §2.1 (migration 0058): the entries a combined `import` entry was made from. Append-only; an original is combined once; written by
// poly_app under app.check_entry_original() and covered by the combined entry's chain row from alg_version 2.
export const journalEntryOriginal = pgTable(
  'journal_entry_original',
  {
    entityId: uuid('entity_id').notNull(),
    entryId: uuid('entry_id').notNull(),
    originalId: uuid('original_id').notNull(),
  },
  (t) => [
    primaryKey({ name: 'journal_entry_original_pkey', columns: [t.entryId, t.originalId] }),
    unique('journal_entry_original_original_id_key').on(t.originalId),
    foreignKey({ name: 'journal_entry_original_entry_fk', columns: [t.entityId, t.entryId], foreignColumns: [journalEntry.entityId, journalEntry.id] }),
    foreignKey({ name: 'journal_entry_original_original_fk', columns: [t.entityId, t.originalId], foreignColumns: [journalEntry.entityId, journalEntry.id] }),
    check('journal_entry_original_not_self', sql`${t.entryId} <> ${t.originalId}`),
  ],
).enableRLS();
