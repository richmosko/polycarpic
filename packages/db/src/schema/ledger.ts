// The ledger tables (ARCH §3.1, §3.2; POLY-107 ruling §1, §2.1). Tables, columns, constraints and keys only: FORCE ROW LEVEL SECURITY,
// policies, grants, functions and triggers are hand-written in 0034_ledger_rules.sql, because the functions need these tables first.
import { sql } from 'drizzle-orm';
import { bigint, check, customType, date, foreignKey, index, integer, numeric, pgTable, primaryKey, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { entity } from './tenancy.ts';

const tstz = (name: string) => timestamp(name, { withTimezone: true });
// POLY-191 D31: the control and bidirectional-control characters no stored text takes. A literal, not a parameter: a CHECK takes no parameter.
// Written as regex escapes, so this source file holds none of the characters.
export const TEXT_CONTROLS = sql.raw(String.raw`'[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]'`);
const xid8 = customType<{ data: string }>({ dataType: () => 'xid8' });
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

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
  },
  (t) => [
    unique('ledger_account_entity_id_id_key').on(t.entityId, t.id),
    unique('ledger_account_entity_id_number_key').on(t.entityId, t.number),
    foreignKey({ name: 'ledger_account_parent_fk', columns: [t.entityId, t.parentId], foreignColumns: [t.entityId, t.id] }),
    check('ledger_account_number_check', sql`char_length(${t.number}) BETWEEN 1 AND 20`),
    check('ledger_account_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 120`),
    check('ledger_account_class_check', sql`${t.class} IN ('asset','liability','equity','income','expense')`),
    check('ledger_account_normal_side_check', sql`${t.normalSide} IN ('debit','credit')`),
    check('ledger_account_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    foreignKey({ name: 'ledger_account_custodial_fk', columns: [t.entityId, t.custodialAccountId], foreignColumns: [custodialAccount.entityId, custodialAccount.id] }),
    check('ledger_account_nature_class_check', sql`${t.natureClass} IN ('cash','fixed_income','marketable','alternative')`),
    check('ledger_account_nature_asset_check', sql`${t.natureClass} IS NULL OR ${t.class} = 'asset'`),
    check('ledger_account_tax_tag_check', sql`${t.taxTag} IN ('st_gain','lt_gain')`),
    uniqueIndex('ledger_account_custodial_nature_key').on(t.custodialAccountId, t.natureClass).where(sql`${t.custodialAccountId} IS NOT NULL AND ${t.natureClass} IS NOT NULL`),
    uniqueIndex('ledger_account_entity_nature_key').on(t.entityId, t.natureClass).where(sql`${t.custodialAccountId} IS NULL AND ${t.natureClass} IS NOT NULL`),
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
  },
  (t) => [
    unique('journal_entry_entity_id_journal_number_key').on(t.entityId, t.journalNumber),
    unique('journal_entry_entity_id_id_key').on(t.entityId, t.id),
    unique('journal_entry_reverses_entry_id_key').on(t.reversesEntryId),
    unique('journal_entry_replaces_entry_id_key').on(t.replacesEntryId),
    foreignKey({ name: 'journal_entry_reverses_fk', columns: [t.entityId, t.reversesEntryId], foreignColumns: [t.entityId, t.id] }),
    foreignKey({ name: 'journal_entry_replaces_fk', columns: [t.entityId, t.replacesEntryId], foreignColumns: [t.entityId, t.id] }),
    check('journal_entry_journal_number_check', sql`${t.journalNumber} >= 1`),
    check('journal_entry_posting_date_check', sql`isfinite(${t.postingDate})`),
    check('journal_entry_description_check', sql`char_length(${t.description}) <= 500`),
    check('journal_entry_description_text_check', sql`${t.description} !~ ${TEXT_CONTROLS}`),
    check('journal_entry_actor_kind_check', sql`${t.actorKind} IN ('user','rule','system')`),
    check('journal_entry_source_ref_check', sql`char_length(${t.sourceRef}) <= 200`),
    check('journal_entry_one_link_check', sql`num_nonnulls(${t.reversesEntryId}, ${t.replacesEntryId}) <= 1`),
    check('journal_entry_not_self_check', sql`${t.reversesEntryId} <> ${t.id} AND ${t.replacesEntryId} <> ${t.id}`),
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
    entryId: uuid('entry_id').notNull(),
    prevHash: bytea('prev_hash').notNull(),
    entryHash: bytea('entry_hash').notNull(),
    algVersion: smallint('alg_version').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.entityId, t.journalNumber] }),
    unique('journal_chain_entry_id_key').on(t.entryId),
    foreignKey({ name: 'journal_chain_entry_fk', columns: [t.entityId, t.entryId], foreignColumns: [journalEntry.entityId, journalEntry.id] }),
    check('journal_chain_journal_number_check', sql`${t.journalNumber} >= 1`),
    check('journal_chain_prev_hash_check', sql`octet_length(${t.prevHash}) = 32`),
    check('journal_chain_entry_hash_check', sql`octet_length(${t.entryHash}) = 32`),
    check('journal_chain_alg_version_check', sql`${t.algVersion} >= 1`),
  ],
).enableRLS();
