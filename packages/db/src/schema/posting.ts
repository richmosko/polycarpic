// The posting tables (ARCH §3.1; POLY-191 ruling §2 and Addendum 5). Tables, columns, constraints and keys only: FORCE ROW LEVEL SECURITY,
// policies, grants, functions and triggers are hand-written in 0040_posting_rules.sql.
import { sql } from 'drizzle-orm';
import { check, customType, foreignKey, integer, numeric, pgTable, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { rawTransaction } from './import.ts';
import { journalEntry, ledgerAccount, TEXT_CONTROLS } from './ledger.ts';

const tstz = (name: string) => timestamp(name, { withTimezone: true });
const xid8 = customType<{ data: string }>({ dataType: () => 'xid8' });

// At most one draft per raw row, written only under a manager's save, post or group (D10, D34). No column references `rule`.
export const draft = pgTable(
  'draft',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    rawTransactionId: uuid('raw_transaction_id').notNull(),
    memo: text('memo'),
    entryId: uuid('entry_id'),
    version: integer('version').notNull().default(1),
    // Forced by draft_10_stamp from the transaction's identity (D16); poly_app holds no grant on either.
    actorKind: text('actor_kind').notNull(),
    actorId: uuid('actor_id').notNull(),
    createdAt: tstz('created_at').defaultNow().notNull(),
    updatedAt: tstz('updated_at').defaultNow().notNull(),
    // The transaction that last raised `version` (addendum 11): its 64-bit id and start time. Written by draft_10_stamp alone; no role
    // holds a write grant on either.
    bumpedXact: xid8('bumped_xact').notNull(),
    bumpedAt: tstz('bumped_at').notNull(),
  },
  (t) => [
    unique('draft_raw_transaction_id_key').on(t.rawTransactionId),
    unique('draft_entity_id_id_key').on(t.entityId, t.id),
    foreignKey({ name: 'draft_raw_fk', columns: [t.entityId, t.rawTransactionId], foreignColumns: [rawTransaction.entityId, rawTransaction.id] }),
    foreignKey({ name: 'draft_entry_fk', columns: [t.entityId, t.entryId], foreignColumns: [journalEntry.entityId, journalEntry.id] }),
    foreignKey({ name: 'draft_actor_id_fkey', columns: [t.actorId], foreignColumns: [user.id] }),
    check('draft_memo_check', sql`char_length(${t.memo}) BETWEEN 1 AND 500`),
    check('draft_memo_text_check', sql`${t.memo} !~ ${TEXT_CONTROLS}`),
    check('draft_actor_kind_check', sql`${t.actorKind} = 'user'`),
  ],
).enableRLS();

// The manager's lines of a saved draft (Addendum 5). A save replaces them; the database deletes them when the draft is linked to its entry.
export const draftLine = pgTable(
  'draft_line',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    draftId: uuid('draft_id').notNull(),
    lineNo: smallint('line_no').notNull(),
    accountId: uuid('account_id'),
    side: text('side').notNull(),
    amount: numeric('amount', { precision: 20, scale: 4, mode: 'string' }).notNull(),
    memo: text('memo'),
  },
  (t) => [
    unique('draft_line_draft_id_line_no_key').on(t.draftId, t.lineNo),
    unique('draft_line_entity_id_id_key').on(t.entityId, t.id),
    foreignKey({ name: 'draft_line_draft_fk', columns: [t.entityId, t.draftId], foreignColumns: [draft.entityId, draft.id] }),
    foreignKey({ name: 'draft_line_account_fk', columns: [t.entityId, t.accountId], foreignColumns: [ledgerAccount.entityId, ledgerAccount.id] }),
    check('draft_line_line_no_check', sql`${t.lineNo} BETWEEN 1 AND 50`),
    check('draft_line_side_check', sql`${t.side} IN ('debit','credit')`),
    check('draft_line_amount_check', sql`${t.amount} > 0`),
    // NaN sorts above every number, so the check above lets it through.
    check('draft_line_amount_nan_check', sql`${t.amount} <> 'NaN'`),
    check('draft_line_amount_cents_check', sql`${t.amount} = round(${t.amount}, 2)`),
    check('draft_line_memo_check', sql`char_length(${t.memo}) <= 500`),
    check('draft_line_memo_text_check', sql`${t.memo} !~ ${TEXT_CONTROLS}`),
  ],
).enableRLS();

// A rule pre-fills the account for one payee and nothing more (D27). No name, no auto-post, no amount fields.
export const rule = pgTable(
  'rule',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entityId: uuid('entity_id').notNull(),
    matchKind: text('match_kind').notNull(),
    pattern: text('pattern').notNull(),
    offsetAccountId: uuid('offset_account_id').notNull(),
    sourceRawTransactionId: uuid('source_raw_transaction_id').notNull(),
    version: integer('version').notNull().default(1),
    // Forced by rule_10_stamp.
    createdBy: uuid('created_by').notNull(),
    createdAt: tstz('created_at').defaultNow().notNull(),
  },
  (t) => [
    unique('rule_entity_id_match_kind_pattern_key').on(t.entityId, t.matchKind, t.pattern),
    foreignKey({ name: 'rule_offset_account_fk', columns: [t.entityId, t.offsetAccountId], foreignColumns: [ledgerAccount.entityId, ledgerAccount.id] }),
    foreignKey({ name: 'rule_source_raw_fk', columns: [t.entityId, t.sourceRawTransactionId], foreignColumns: [rawTransaction.entityId, rawTransaction.id] }),
    check('rule_match_kind_check', sql`${t.matchKind} IN ('equals','starts_with','contains')`),
    check('rule_pattern_check', sql`char_length(${t.pattern}) BETWEEN 1 AND 100`),
    check('rule_pattern_text_check', sql`${t.pattern} !~ ${TEXT_CONTROLS}`),
  ],
).enableRLS();
