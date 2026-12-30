// Accounts (POLY-210 ruling §2, §4, §5, §8; POLY-65 Addenda 1 to 3): a manager adds, renames, makes inactive and removes an account anywhere the chart
// allows, and any member reads the tree. Every function runs on the caller's transaction as the signed-in user (poly_app). The database decides who
// may write and what shape a row has (ledger_account_30_shape, ledger_account_45_lifecycle, app.remove_ledger_account); the refusals here are the
// clear codes sent before a statement is, and the codes the routes map. The number is computed here, with the parent row locked.
import { sql, type Tx } from '@poly/db';
import { LedgerInputError, LedgerRefused } from './errors.ts';
import { CHILD_PARENT_MAX, guarded, nextChildNumber, refused } from './internal.ts';

import { CUSTODIAL_TYPES, GROUP_KEYS, type ChartAdd, type ChartRow, type ChartTree, type CustodialType, type GroupKey } from './chart-types.ts';
import type { MoveDone, MoveEnd, MovePreview, MoveRow, NatureClass } from './chart-types.ts';
import { isReservedEquityName } from './chart-types.ts';
import { postableAccounts } from './reads.ts';
import { liveOpenings } from './manual-reads.ts';
import { chartBalances, utcToday } from './gl-reads.ts';

export { GROUP_KEYS };
export { moveTargets } from './chart-types.ts';
export type { GroupKey };

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
/** The database's character class for stored names (ledger_account_name_text_check): the C0/C1 controls, the bidirectional controls and every character that draws nothing (POLY-190 C8, POLY-313). */
export const NAME_CONTROLS = /[\u0001-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180d\u180e\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/u;
/**
 * U+FE0F, the emoji presentation mark, where it changes nothing drawn: anywhere but straight after a symbol whose default drawing is the plain
 * one (Emoji and not Emoji_Presentation, Unicode 18, written out as the CHECK writes it) or inside a keycap (POLY-313, the Principal's E).
 */
export const NAME_BARE_MARK = /(?:^|[^0-9#*\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u2199\u21a9-\u21aa\u2328\u23cf\u23ed-\u23ef\u23f1-\u23f2\u23f8-\u23fa\u24c2\u25aa-\u25ab\u25b6\u25c0\u25fb-\u25fc\u2600-\u2604\u260e\u2611\u2618\u261d\u2620\u2622-\u2623\u2626\u262a\u262e-\u262f\u2638-\u263a\u2640\u2642\u265f-\u2660\u2663\u2665-\u2666\u2668\u267b\u267e\u2692\u2694-\u2697\u2699\u269b-\u269c\u26a0\u26a7\u26b0-\u26b1\u26c8\u26cf\u26d1\u26d3\u26e9\u26f0-\u26f1\u26f4\u26f7-\u26f9\u2702\u2708-\u2709\u270c-\u270d\u270f\u2712\u2714\u2716\u271d\u2721\u2733-\u2734\u2744\u2747\u2763-\u2764\u27a1\u2934-\u2935\u2b05-\u2b07\u3030\u303d\u3297\u3299\u{1f170}-\u{1f171}\u{1f17e}-\u{1f17f}\u{1f202}\u{1f237}\u{1f321}\u{1f324}-\u{1f32c}\u{1f336}\u{1f37d}\u{1f396}-\u{1f397}\u{1f399}-\u{1f39b}\u{1f39e}-\u{1f39f}\u{1f3cb}-\u{1f3ce}\u{1f3d4}-\u{1f3df}\u{1f3f3}\u{1f3f5}\u{1f3f7}\u{1f43f}\u{1f441}\u{1f4fd}\u{1f549}-\u{1f54a}\u{1f56f}-\u{1f570}\u{1f573}-\u{1f579}\u{1f587}\u{1f58a}-\u{1f58d}\u{1f590}\u{1f5a5}\u{1f5a8}\u{1f5b1}-\u{1f5b2}\u{1f5bc}\u{1f5c2}-\u{1f5c4}\u{1f5d1}-\u{1f5d3}\u{1f5dc}-\u{1f5de}\u{1f5e1}\u{1f5e3}\u{1f5e8}\u{1f5ef}\u{1f5f3}\u{1f5fa}\u{1f6cb}\u{1f6cd}-\u{1f6cf}\u{1f6e0}-\u{1f6e5}\u{1f6e9}\u{1f6f0}\u{1f6f3}])\ufe0f|[0-9#*]\ufe0f(?:$|[^\u20e3])/u;
const FOUR = /^[1-7][0-9]{3}$/;
/** Accounts the system posts to by key, and Expenses (POLY-243 K4: only its three groups sit under it): nothing is added under them (R5). */
const CLOSED_KEYS: readonly string[] = ['suspense', 'cash_in_transit', 'opening_balance_equity', 'st_gain', 'lt_gain', 'reconciliation_adjustments', 'expenses'];

/** NFC-normalized and trimmed, 1 to 120 characters, no control, bidirectional or invisible character. */
export function cleanAccountName(name: unknown): string {
  if (typeof name !== 'string') throw new LedgerInputError('bad_name', 'name is text');
  const n = name.normalize('NFC').trim();
  const len = Array.from(n).length;
  if (len < 1 || len > 120) throw new LedgerInputError('bad_name', 'name is 1 to 120 characters');
  if (NAME_CONTROLS.test(n) || NAME_BARE_MARK.test(n)) throw new LedgerInputError('bad_name', 'name takes no control, bidirectional or invisible characters');
  return n;
}

const reservedFor = (cls: ChartRow['class'], cleaned: string): boolean => cls === 'equity' && isReservedEquityName(cleaned);
const RESERVED = (): LedgerInputError => new LedgerInputError('reserved_name', 'an equity account cannot take that name');

type PgErr = { code?: unknown; constraint?: unknown; message?: unknown; cause?: unknown };
function pgError(e: unknown): PgErr | null {
  for (let x = e as PgErr | undefined, i = 0; x && typeof x === 'object' && i < 5; x = x.cause as PgErr | undefined, i++) {
    if (typeof x.code === 'string') return x;
  }
  return null;
}
const isDuplicateName = (e: unknown): boolean => {
  const p = pgError(e);
  return p?.code === '23505' && p.constraint === 'ledger_account_sibling_name_key';
};

type ParentRow = {
  id: string;
  number: string;
  system_key: string | null;
  tax_tag: string | null;
  custodial_account_id: string | null;
  class: ChartRow['class'];
  nature_class: string | null;
  inactive: boolean;
  /** POLY-215: a contra parent makes every account under it contra. Read under the parent's lock. */
  contra: boolean;
  /** POLY-243 K2: the one key on the parent's path (the parent included) that is a category group; null outside the groups. */
  group_key: string | null;
  /** The system_key of the parent's own parent (K5: a level-2 parent is a category whose parent is a group); null at a root. */
  up_key: string | null;
  legacy: boolean;
};

/** Lock the parent and read where it sits. A parent that is not there or not visible is `not_found`. */
async function lockParent(tx: Tx, entityId: string, parentId: string): Promise<ParentRow> {
  const locked = await tx.execute<{ id: string }>(sql`
    SELECT a.id FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${parentId}::uuid FOR NO KEY UPDATE`);
  if (locked.rows.length === 0) throw new LedgerRefused();
  const res = await tx.execute<ParentRow>(sql`
    WITH RECURSIVE up AS (
      SELECT a.id, a.number, a.system_key, a.tax_tag, a.custodial_account_id, a.class, a.nature_class, a.inactive_at, a.contra, a.parent_id, 0 AS steps
        FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${parentId}::uuid
      UNION ALL
      SELECT p.id, p.number, p.system_key, p.tax_tag, p.custodial_account_id, p.class, p.nature_class, p.inactive_at, p.contra, p.parent_id, up.steps + 1
        FROM public.ledger_account p JOIN up ON p.id = up.parent_id WHERE p.entity_id = ${entityId}::uuid AND up.steps < 13)
    SELECT (SELECT u.id FROM up u WHERE u.steps = 0) AS id, (SELECT u.number FROM up u WHERE u.steps = 0) AS number,
           (SELECT u.system_key FROM up u WHERE u.steps = 0) AS system_key, (SELECT u.tax_tag FROM up u WHERE u.steps = 0) AS tax_tag,
           (SELECT u.custodial_account_id FROM up u WHERE u.steps = 0) AS custodial_account_id,
           (SELECT u.class FROM up u WHERE u.steps = 0) AS class, (SELECT u.nature_class FROM up u WHERE u.steps = 0) AS nature_class,
           (SELECT u.inactive_at IS NOT NULL FROM up u WHERE u.steps = 0) AS inactive, (SELECT u.contra FROM up u WHERE u.steps = 0) AS contra,
           (SELECT min(u.system_key) FROM up u WHERE u.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense')) AS group_key,
           (SELECT u.system_key FROM up u WHERE u.steps = 1) AS up_key,
           coalesce((SELECT bool_or(u.system_key = 'legacy_expenses') FROM up u), false) AS legacy`);
  const r = res.rows[0];
  if (!r || r.id === null) throw new LedgerRefused();
  return r;
}

const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = [];
  for (let n = from; n <= to; n += step) out.push(n);
  return out;
};

/** Of `candidates` in order, the first after the highest existing child that is free, else the lowest free; null when none. */
function pick(candidates: number[], children: number[], used: Set<string>): number | null {
  const highest = children.length === 0 ? -1 : Math.max(...children);
  const after = candidates.find((n) => n > highest && !used.has(String(n)));
  if (after !== undefined) return after;
  return candidates.find((n) => !used.has(String(n))) ?? null;
}

/** The parent is a category group (POLY-243 K5: decided from keys, not from steps to the root). */
const isGroup = (key: string | null): boolean => key !== null && (GROUP_KEYS as readonly string[]).includes(key);

/**
 * The number of a new category (Addendum 2). Directly under a group: a multiple of 50 from N050 to N950 in the block N000 of the group's first
 * digit (POLY-243 K5: the investment group at 5010 hands out 5050-5950), `<group number>-NNN` when full. Under a level-1 category `P`: `P+1` to
 * `P+49`, `P-NNN` when full. Anywhere deeper: `P-NNN`. Past `-999`: `range_full`. The level is read from the keys on the parent chain, never from
 * the digits. Call with the parent locked, and only under a category group.
 */
async function nextCategoryNumber(tx: Tx, entityId: string, parent: ParentRow): Promise<string> {
  const level1 = isGroup(parent.system_key);
  const level2 = parent.system_key === null && isGroup(parent.up_key) && FOUR.test(parent.number);
  if ((level1 || level2) && FOUR.test(parent.number)) {
    const p = level1 ? Number(parent.number[0]) * 1000 : Number(parent.number);
    const candidates = level1 ? range(p + 50, p + 950, 50) : range(p + 1, p + 49, 1);
    const low = candidates[0]!;
    const high = candidates[candidates.length - 1]!;
    const res = await tx.execute<{ number: string }>(sql`
      SELECT a.number FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.number ~ '^[1-7][0-9]{3}$' AND a.number::int BETWEEN ${low} AND ${high}`);
    const used = new Set(res.rows.map((r) => r.number));
    const kids = await tx.execute<{ number: string }>(sql`
      SELECT a.number FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.parent_id = ${parent.id}::uuid AND a.number ~ '^[1-7][0-9]{3}$'`);
    const n = pick(candidates, kids.rows.map((r) => Number(r.number)).filter((x) => x >= low && x <= high), used);
    if (n !== null) return String(n);
  }
  return nextChildNumber(tx, entityId, parent.number);
}

export interface CreateAccountInput {
  parentId: string;
  name: string;
  /** Required under a category group, refused anywhere else. */
  taxTag?: string;
  /** POLY-215: mark it contra (its normal side is opposite its class's). Under a contra parent it is contra whatever is sent. */
  contra?: boolean;
}

/** The side that raises an account of this class: the class's side, the opposite when contra (POLY-215 ruling §1). */
function sideOf(cls: ChartRow['class'], contra: boolean): 'debit' | 'credit' {
  return (cls === 'asset' || cls === 'expense') !== contra ? 'debit' : 'credit';
}

/**
 * Add an account anywhere the chart takes one (ruling §2): the server derives the class, the normal side, the nature class and the number.
 * Refusals: `bad_parent` (a closed, custodial, inactive or legacy parent), `bad_tag`, `range_full`, `bad_name`, `duplicate`; an unseen parent is `not_found`.
 * POLY-215: under a contra parent the account is contra whatever `contra` says; the side is the class's, flipped when contra.
 */
export async function createAccount(tx: Tx, entityId: string, i: CreateAccountInput): Promise<{ id: string; number: string }> {
  return addAccount(tx, entityId, i, null);
}

/**
 * POLY-209 ruling §2: createAccount's body with the number given, for the chart copy alone. index.ts does not export it (T5): no route takes a
 * number. The number must fit P7's forms for the parent (the database refuses it anyway); otherwise `bad_number`.
 */
export async function createAccountAt(tx: Tx, entityId: string, i: CreateAccountInput & { number: string }): Promise<{ id: string; number: string }> {
  if (typeof i.number !== 'string') throw new LedgerInputError('bad_number', 'number is text');
  return addAccount(tx, entityId, i, i.number);
}

/** P7 (0059's shape guard): the number forms a signed-in user may give an account under this parent. */
function numberFits(parent: ParentRow, n: string): boolean {
  if (FOUR.test(parent.number) && FOUR.test(n)) {
    const v = Number(n);
    if (isGroup(parent.system_key)) {
      const p = Number(parent.number[0]) * 1000;
      if (v >= p + 50 && v <= p + 950 && (v - p) % 50 === 0) return true;
    } else if (isGroup(parent.up_key)) {
      const p = Number(parent.number);
      if (v >= p + 1 && v <= p + 49) return true;
    }
  }
  return n.startsWith(`${parent.number}-`) && /^[0-9]{3}$/.test(n.slice(parent.number.length + 1));
}

async function addAccount(tx: Tx, entityId: string, i: CreateAccountInput, at: string | null): Promise<{ id: string; number: string }> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (typeof i.parentId !== 'string' || !UUID.test(i.parentId)) throw new LedgerInputError('bad_id', 'parentId is not a uuid');
  if (i.taxTag !== undefined && typeof i.taxTag !== 'string') throw new LedgerInputError('bad_tag', 'taxTag is text');
  if (i.contra !== undefined && typeof i.contra !== 'boolean') throw new LedgerInputError('invalid', 'contra is true or false');
  const name = cleanAccountName(i.name);
  return guarded(async () => {
    const parent = await lockParent(tx, entityId, i.parentId);
    if (parent.custodial_account_id !== null || (parent.system_key !== null && CLOSED_KEYS.includes(parent.system_key)) || parent.legacy || parent.inactive) {
      throw new LedgerInputError('bad_parent', 'nothing can be added under this account');
    }
    const grouped = isGroup(parent.group_key);
    if (grouped) {
      if (i.taxTag === undefined) throw new LedgerInputError('bad_tag', 'an account under a category group needs a tax tag');
      const tag = await tx.execute<{ chart_group: string }>(sql`SELECT t.chart_group FROM public.tax_tag t WHERE t.code = ${i.taxTag}`);
      if (tag.rows[0]?.chart_group !== parent.group_key) throw new LedgerInputError('bad_tag', 'the tax tag does not belong to the parent\'s group');
    } else if (i.taxTag !== undefined) {
      throw new LedgerInputError('bad_tag', 'a tax tag belongs only under a category group');
    }
    if (at !== null && parent.number.length > CHILD_PARENT_MAX) throw new LedgerInputError('too_deep', 'this account is nested too deep for a child');
    if (at !== null && !numberFits(parent, at)) throw new LedgerInputError('bad_number', 'the number does not fit under this parent');
    const number = at ?? (grouped ? await nextCategoryNumber(tx, entityId, parent) : await nextChildNumber(tx, entityId, parent.number));
    if (at === null && reservedFor(parent.class, name)) throw RESERVED();
    const contra = parent.contra || (i.contra ?? false);
    const side = sideOf(parent.class, contra);
    try {
      const res = await tx.execute<{ id: string }>(sql`
        INSERT INTO public.ledger_account (entity_id, number, name, parent_id, class, normal_side, currency, nature_class, tax_tag, contra)
        VALUES (${entityId}::uuid, ${number}, ${name}, ${parent.id}::uuid, ${parent.class}, ${side}, 'USD', ${parent.nature_class}, ${i.taxTag ?? null}, ${contra})
        RETURNING id`);
      return { id: res.rows[0]!.id, number };
    } catch (e) {
      if (isDuplicateName(e)) throw new LedgerInputError('duplicate', 'an account of that name is already under this parent');
      throw e;
    }
  });
}

/** Rename an account of the chart's own making (no system_key, no custodial), active or inactive; any other account is `not_editable`. */
export async function renameAccount(tx: Tx, entityId: string, accountId: string, rawName: string): Promise<void> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (typeof accountId !== 'string' || !UUID.test(accountId)) throw new LedgerInputError('bad_id', 'accountId is not a uuid');
  const name = cleanAccountName(rawName);
  return guarded(async () => {
    const found = await tx.execute<{ system_key: string | null; custodial_account_id: string | null; class: ChartRow['class']; name: string }>(sql`
      SELECT a.system_key, a.custodial_account_id, a.class, a.name FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid FOR NO KEY UPDATE`);
    const a = found.rows[0];
    if (!a) throw new LedgerRefused();
    if (a.system_key !== null || a.custodial_account_id !== null) throw new LedgerInputError('not_editable', 'this account is kept by the books or belongs to a custodial account');
    if (name !== a.name && reservedFor(a.class, name)) throw RESERVED();
    try {
      await tx.execute(sql`UPDATE public.ledger_account SET name = ${name} WHERE entity_id = ${entityId}::uuid AND id = ${accountId}::uuid`);
    } catch (e) {
      if (isDuplicateName(e)) throw new LedgerInputError('duplicate', 'an account of that name is already under this parent');
      if (refused(e)) throw new LedgerRefused();
      throw e;
    }
  });
}

const messageOf = (e: unknown, sqlstate: string): string | null => {
  for (let x = e as PgErr | undefined, i = 0; x && typeof x === 'object' && i < 5; x = x.cause as PgErr | undefined, i++) {
    if (x.code === sqlstate && typeof x.message === 'string') return x.message;
  }
  return null;
};

export interface EditAccountInput {
  name: string;
  contra: boolean;
}

/**
 * Edit an account of the chart's own making (POLY-215 ruling §3): its name and whether it is contra, in one transaction. The name is written only
 * when it changed, then the flag only when it changed. The database holds the contra rules (ledger_account_46_contra): `contra_has_entries`,
 * `contra_has_children`, `contra_parent`; the name's codes are `renameAccount`'s. Any refusal is thrown, so the caller's transaction rolls the name
 * back too. A system or custodial account is `not_editable`; an unseen account, or a caller who is not a manager, is `not_found`.
 */
export async function editAccount(tx: Tx, entityId: string, accountId: string, i: EditAccountInput): Promise<void> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (typeof accountId !== 'string' || !UUID.test(accountId)) throw new LedgerInputError('bad_id', 'accountId is not a uuid');
  if (typeof i.contra !== 'boolean') throw new LedgerInputError('invalid', 'contra is true or false');
  const name = cleanAccountName(i.name);
  return guarded(async () => {
    const found = await tx.execute<{ system_key: string | null; custodial_account_id: string | null; name: string; contra: boolean; class: ChartRow['class'] }>(sql`
      SELECT a.system_key, a.custodial_account_id, a.name, a.contra, a.class FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid FOR NO KEY UPDATE`);
    const a = found.rows[0];
    if (!a) throw new LedgerRefused();
    if (a.system_key !== null || a.custodial_account_id !== null) throw new LedgerInputError('not_editable', 'this account is kept by the books or belongs to a custodial account');
    if (name !== a.name && reservedFor(a.class, name)) throw RESERVED();
    try {
      if (name !== a.name) {
        await tx.execute(sql`UPDATE public.ledger_account SET name = ${name} WHERE entity_id = ${entityId}::uuid AND id = ${accountId}::uuid`);
      }
      if (i.contra !== a.contra) {
        await tx.execute(sql`UPDATE public.ledger_account SET contra = ${i.contra} WHERE entity_id = ${entityId}::uuid AND id = ${accountId}::uuid`);
      }
    } catch (e) {
      if (isDuplicateName(e)) throw new LedgerInputError('duplicate', 'an account of that name is already under this parent');
      const m = messageOf(e, '23514');
      if (m !== null) {
        if (m.endsWith('has entries; it cannot change to or from contra')) throw new LedgerInputError('contra_has_entries', 'the account has entries');
        if (m.endsWith('has sub-accounts; it cannot change to or from contra')) throw new LedgerInputError('contra_has_children', 'an account sits under it');
        if (m.endsWith('is under a contra account; it cannot change to or from contra')) throw new LedgerInputError('contra_parent', 'it is under a contra account');
        if (m.endsWith('is a system or custodial account; it cannot change to or from contra')) throw new LedgerInputError('not_editable', 'this account is kept by the books or belongs to a custodial account');
      }
      if (refused(e)) throw new LedgerRefused();
      throw e;
    }
  });
}

/**
 * Make an account inactive, or active again (ruling §4). The database holds every rule (ledger_account_45_lifecycle): `not_editable` (a system or
 * custodial account), `has_children` (an active child), `has_balance` (a balance-sheet account that holds a balance), `parent_inactive` (made
 * active while the account above it is inactive, POLY-190 C9). An unseen account, or a caller who is not a manager, is `not_found`.
 */
export async function setAccountInactive(tx: Tx, entityId: string, accountId: string, inactive: boolean): Promise<void> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (typeof accountId !== 'string' || !UUID.test(accountId)) throw new LedgerInputError('bad_id', 'accountId is not a uuid');
  return guarded(async () => {
    const found = await tx.execute<{ id: string }>(sql`
      SELECT a.id FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid FOR NO KEY UPDATE`);
    if (found.rows.length === 0) throw new LedgerRefused();
    try {
      const res = await tx.execute(sql`
        UPDATE public.ledger_account SET inactive_at = ${inactive ? sql`statement_timestamp()` : sql`NULL`}
         WHERE entity_id = ${entityId}::uuid AND id = ${accountId}::uuid`);
      if (res.rowCount === 0) throw new LedgerRefused();
    } catch (e) {
      const m = messageOf(e, '23514');
      if (m !== null) {
        if (m.endsWith('is a system or custodial account; it cannot be made inactive')) throw new LedgerInputError('not_editable', 'this account is kept by the books or belongs to a custodial account');
        if (m.endsWith('has active sub-accounts; it cannot be made inactive')) throw new LedgerInputError('has_children', 'an account under it is still active');
        if (m.endsWith('holds a balance; it cannot be made inactive')) throw new LedgerInputError('has_balance', 'the account holds a balance');
        if (m.endsWith('is under an inactive account; it cannot be made active')) throw new LedgerInputError('parent_inactive', 'the account above it is inactive');
      }
      throw e;
    }
  });
}

/**
 * Remove an account nothing has ever used (ruling §5). `not_editable` for a system or custodial account; `has_children` and `in_use` when a
 * foreign key holds the row; an unseen account, or a caller who is not a manager, is `not_found`.
 */
export async function removeAccount(tx: Tx, entityId: string, accountId: string): Promise<void> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerInputError('bad_id', 'entityId is not a uuid');
  if (typeof accountId !== 'string' || !UUID.test(accountId)) throw new LedgerInputError('bad_id', 'accountId is not a uuid');
  return guarded(async () => {
    try {
      await tx.execute(sql`SELECT app.remove_ledger_account(${entityId}::uuid, ${accountId}::uuid)`);
    } catch (e) {
      if (messageOf(e, '23514')?.endsWith('is a system or custodial account; it cannot be removed')) {
        throw new LedgerInputError('not_editable', 'this account is kept by the books or belongs to a custodial account');
      }
      const p = pgError(e);
      if (p?.code === '23503') {
        if (p.constraint === 'ledger_account_parent_fk') throw new LedgerInputError('has_children', 'an account sits under it');
        if (p.constraint === 'journal_line_account_fk' || p.constraint === 'draft_line_account_fk' || p.constraint === 'rule_offset_account_fk'
          || p.constraint === 'provider_category_map_account_fk') {
          throw new LedgerInputError('in_use', 'the account has been used');
        }
      }
      throw e;
    }
  });
}

/** What Add account offers under a row (ruling §6.2). `null` at the call site means nothing can be added. */
function addFor(systemKey: string | null): ChartAdd {
  const ledger = true;
  switch (systemKey) {
    case 'cash': return { ledger, custodialTypes: ['checking', 'savings', 'brokerage'], preselect: 'custodial' };
    case 'alternative': return { ledger, custodialTypes: ['crypto_wallet'], preselect: 'ledger' };
    case 'fixed_income':
    case 'marketable': return { ledger, custodialTypes: ['brokerage'], preselect: 'ledger' };
    case 'credit_cards': return { ledger, custodialTypes: ['credit_card'], preselect: 'custodial' };
    case 'assets': return { ledger, custodialTypes: ['checking', 'savings', 'brokerage', 'crypto_wallet'], preselect: 'ledger' };
    case 'liabilities': return { ledger, custodialTypes: ['credit_card'], preselect: 'ledger' };
    default: return { ledger, custodialTypes: [], preselect: 'ledger' };
  }
}

/**
 * The whole chart as the Chart of accounts tab draws it (POLY-65 Addendum 7, POLY-210 §8): every account of the entity, roots included, flat and in
 * number order (text order is tree order), with its class, group, tag, custodial marker, state and the flags. The flags are hints a manager's
 * screen draws; every write re-checks them. Any member reads the tree; a non-member, a malformed id and an unknown entity are one refusal (S38).
 * It runs as the caller under RLS and filters `entity_id` itself.
 */
export async function chartTree(tx: Tx, entityId: string, asOf: string = utcToday()): Promise<ChartTree> {
  if (typeof entityId !== 'string' || !UUID.test(entityId)) throw new LedgerRefused();
  const role = await tx.execute<{ member: boolean; manager: boolean }>(
    sql`SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager`,
  );
  if (!role.rows[0]?.member) throw new LedgerRefused();
  const manager = role.rows[0].manager;
  const rows = await tx.execute<{
    id: string; number: string; name: string; parent_id: string | null; depth: number; class: ChartRow['class']; tax_tag: string | null;
    nature_class: string | null; system_key: string | null; group_key: string | null; root_key: string | null; inactive: boolean; legacy: boolean; normal_side: 'debit' | 'credit';
    contra: boolean;
    c_id: string | null; c_name: string | null; c_institution: string | null; c_type: string | null; c_mask: string | null;
  }>(sql`
    WITH RECURSIVE tree AS (
      SELECT a.id, a.number, a.name, a.parent_id, 0 AS depth, a.class, a.tax_tag, a.nature_class, a.system_key, a.custodial_account_id, a.inactive_at,
             a.system_key AS root_key, a.system_key = 'legacy_expenses' AS legacy,
             CASE WHEN a.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense') THEN a.system_key END AS group_key
        FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.parent_id IS NULL
      UNION ALL
      SELECT c.id, c.number, c.name, c.parent_id, tree.depth + 1, c.class, c.tax_tag, c.nature_class, c.system_key, c.custodial_account_id, c.inactive_at,
             tree.root_key, tree.legacy OR c.system_key = 'legacy_expenses',
             -- POLY-243 K9: the group is set on the groups and below; the three expense groups sit one level under Expenses, which has none.
             coalesce(tree.group_key, CASE WHEN c.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense') THEN c.system_key END)
        FROM public.ledger_account c JOIN tree ON c.parent_id = tree.id WHERE c.entity_id = ${entityId}::uuid)
    SELECT t.id, t.number, t.name, t.parent_id, t.depth, t.class, t.tax_tag, t.nature_class, t.system_key, t.group_key, t.root_key, t.legacy,
           t.inactive_at IS NOT NULL AS inactive, n.normal_side, n.contra,
           k.id AS c_id, k.name AS c_name, k.institution AS c_institution, k.account_type AS c_type, k.number_mask AS c_mask
      FROM tree t JOIN public.ledger_account n ON n.entity_id = ${entityId}::uuid AND n.id = t.id
      LEFT JOIN public.custodial_account k ON k.entity_id = ${entityId}::uuid AND k.id = t.custodial_account_id
     ORDER BY t.number COLLATE "C"`);
  if (rows.rows.length === 0) throw new Error('chart tree: a member sees an entity with no accounts');
  // POLY-259: the treatments that fit this entity. One fits when the entity's template (its own, else its type's) holds a row carrying it, or one
  // of the entity's accounts already carries it (which covers the base rows every chart starts with). A template with no treatment rows (bare),
  // or none at all (a type with no template), offers every one: there is nothing to go by. The template's codes come from app.template_treatments,
  // which looks the type and the template up by key, so this statement names no table it cannot filter by the entity (SECURITY C-97). A help for
  // the lists, not a boundary: createAccount still takes any treatment of the group.
  const tags = await tx.execute<{ code: string; chart_group: string }>(sql`
    WITH tpl AS (SELECT app.template_treatments(e.type_id, e.chart_template) AS codes FROM public.entity e WHERE e.id = ${entityId}::uuid),
         used AS (SELECT DISTINCT a.tax_tag FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.tax_tag IS NOT NULL)
    SELECT t.code, t.chart_group
      FROM public.tax_tag t
     WHERE cardinality((SELECT codes FROM tpl)) = 0
        OR t.code = ANY ((SELECT codes FROM tpl)::text[])
        OR t.code IN (SELECT u.tax_tag FROM used u)
     ORDER BY t.chart_group, t.code`);
  const postable = new Set((await postableAccounts(tx, entityId)).map((p) => p.id));

  // POLY-206: every account's balance and total at asOf, and the computed equity lines; one query for the whole chart, any member. POLY-244:
  // the same pass over the lines gives the manager's two journal hints (balance held, has lines), so no hint reads journal_line again.
  const balances = await chartBalances(tx, entityId, asOf);

  // The hints that need the tables that point at an account: a manager's screen only, one query for the whole tree.
  const balanceHeld = manager ? balances.held : new Set<string>();
  // POLY-215 contraLock 'entries': any journal line, reversals included, as ledger_account_46_contra C4 counts them.
  const hasLines = manager ? balances.lined : new Set<string>();
  const used = new Set<string>(hasLines);
  if (manager) {
    const refs = await tx.execute<{ id: string }>(sql`
      SELECT a.id FROM public.ledger_account a
       WHERE a.entity_id = ${entityId}::uuid AND (
             EXISTS (SELECT 1 FROM public.draft_line d WHERE d.entity_id = ${entityId}::uuid AND d.account_id = a.id OFFSET 0)
          OR EXISTS (SELECT 1 FROM public.rule r WHERE r.entity_id = ${entityId}::uuid AND r.offset_account_id = a.id OFFSET 0)
          OR EXISTS (SELECT 1 FROM public.provider_category_map m WHERE m.entity_id = ${entityId}::uuid AND m.account_id = a.id OFFSET 0))`);
    for (const r of refs.rows) used.add(r.id);
  }
  const openings = manager ? await liveOpenings(tx, entityId) : new Map<string, { entryId: string; journalNumber: string }>();
  // POLY-220: the current feed ranges of each custodial account, for the locked rows of a manager's screen.
  const feeds = new Map<string, { start: string; end: string | null }[]>();
  if (manager) {
    const fr = await tx.execute<{ custodial: string; start: string; end: string | null }>(sql`
      SELECT f.custodial_account_id AS custodial, f.starts_on::text AS start, f.ends_on::text AS end
        FROM public.custodial_feed_current f WHERE f.entity_id = ${entityId}::uuid ORDER BY f.starts_on`);
    for (const r of fr.rows) feeds.set(r.custodial, [...(feeds.get(r.custodial) ?? []), { start: r.start, end: r.end }]);
  }
  const hasChild = new Set<string>();
  const hasActiveChild = new Set<string>();
  const inactiveIds = new Set(rows.rows.filter((r) => r.inactive).map((r) => r.id));
  const contraIds = new Set(rows.rows.filter((r) => r.contra).map((r) => r.id));
  for (const r of rows.rows) {
    if (r.parent_id !== null) {
      hasChild.add(r.parent_id);
      if (!r.inactive) hasActiveChild.add(r.parent_id);
    }
  }

  const accounts: ChartRow[] = rows.rows.map((r) => {
    const own = r.system_key === null && r.c_id === null;
    const closed = r.c_id !== null || (r.system_key !== null && CLOSED_KEYS.includes(r.system_key)) || r.legacy || r.inactive;
    const category = r.class === 'income' || r.class === 'expense';
    // POLY-211: the hand predicate is the postable one less the securities accounts (a nature class of fixed income or marketable).
    const lockedAccount = r.c_id !== null && ((r.c_type === 'credit_card' && r.class === 'liability') || (r.c_type !== null && ['checking', 'savings', 'brokerage'].includes(r.c_type) && r.nature_class === 'cash'));
    // POLY-220 H1: an active locked account takes a hand entry (on a day no feed covers; the day rule is the dialog's and the database's).
    const canEnter = manager && ((postable.has(r.id) && r.nature_class !== 'fixed_income' && r.nature_class !== 'marketable') || (lockedAccount && !r.inactive));
    const locked = r.c_id !== null && ((r.c_type === 'credit_card' && r.class === 'liability') || (r.c_type !== null && ['checking', 'savings', 'brokerage'].includes(r.c_type) && r.nature_class === 'cash'));
    const feedRanges = locked && manager ? (feeds.get(r.c_id!) ?? []) : [];
    const opening = canEnter || (locked && manager) ? (openings.get(r.id) ?? null) : null;
    // POLY-215 ruling §3: why Edit cannot change the flag, first that applies; null on a row a manager cannot edit.
    const contraLock: ChartRow['contraLock'] = !(manager && own) ? null
      : r.parent_id !== null && contraIds.has(r.parent_id) ? 'parent'
      : hasLines.has(r.id) ? 'entries'
      : hasChild.has(r.id) ? 'children'
      : null;
    return {
      id: r.id, number: r.number, name: r.name, parentId: r.parent_id, depth: r.depth, class: r.class,
      group: r.group_key as ChartRow['group'], taxTag: r.tax_tag, natureClass: r.nature_class,
      custodial: r.c_id === null ? null : { id: r.c_id, name: r.c_name!, institution: r.c_institution!, accountType: r.c_type!, numberLast4: r.c_mask },
      postable: postable.has(r.id),
      inactive: r.inactive,
      add: manager && !closed && r.number.length <= CHILD_PARENT_MAX ? addFor(r.system_key) : null,
      canRename: manager && own,
      canDeactivate: manager && own && !r.inactive && !hasActiveChild.has(r.id) && (category || !balanceHeld.has(r.id)),
      // POLY-190 C9: the account above it is active (a root has none).
      canReactivate: manager && own && r.inactive && (r.parent_id === null || !inactiveIds.has(r.parent_id)),
      canRemove: manager && own && !hasChild.has(r.id) && !used.has(r.id),
      normalSide: r.normal_side,
      contra: r.contra,
      contraLock,
      canEnter,
      opening,
      canOpen: canEnter && (r.class === 'asset' || r.class === 'liability') && opening === null,
      canAdjust: locked && manager && !r.inactive && feedRanges.length > 0,
      feedRanges,
      canMove: manager && own,
      systemKey: r.system_key,
      // POLY-206: from the one aggregate query below (G9).
      balance: balances.byAccount.get(r.id)?.balance ?? '0.00',
      total: balances.byAccount.get(r.id)?.total ?? '0.00',
    };
  });
  const pageCustodialTypes: CustodialType[] = manager ? CUSTODIAL_TYPES.filter((t) => t !== 'tax_authority') : [];
  return { accounts, tags: tags.rows.map((t) => ({ code: t.code, chartGroup: t.chart_group })), canEdit: manager, pageCustodialTypes,
    asOf: balances.asOf, period: balances.period, equity: balances.equity };
}

const NATURES: readonly string[] = ['cash', 'fixed_income', 'marketable', 'alternative'];
const natureOf = (n: string | null): NatureClass | null => (n !== null && NATURES.includes(n) ? (n as NatureClass) : null);

/** POLY-212 §6: a move's database refusal as its code, read by how the message ends; null for anything else. */
function moveRefusal(e: unknown): LedgerInputError | null {
  const p = pgError(e);
  if (p === null) return null;
  if (p.code === '40P01' || p.code === '40001' || p.code === '55P03') return new LedgerInputError('busy', 'the chart is busy; try again');
  if (p.code === '23505') {
    if (p.constraint === 'ledger_account_sibling_name_key') return new LedgerInputError('duplicate', 'an account of that name is already under this parent');
    if (p.constraint === 'ledger_account_entity_id_number_key') return new LedgerInputError('preview_stale', 'the numbers changed since the preview');
    return null;
  }
  const m = messageOf(e, '23514');
  if (m === null) return null;
  const code: LedgerInputError['code'] | null =
    m.endsWith('is a system or custodial account; it cannot be moved') ? 'not_editable'
    : /is already under account [0-9a-f-]+$/.test(m) ? 'same_parent'
    : m.endsWith('cannot move under itself or an account beneath it') ? 'cycle'
    : /(cannot move under|cannot sit under) account [0-9a-f-]+$/.test(m) ? 'bad_parent'
    : / differs from its parent's class [a-z]+$/.test(m) ? 'wrong_class'
    : m.endsWith('under a category group needs a tax tag') || m.endsWith('does not belong to its group') ? 'bad_tag'
    : m.endsWith('is under a contra account and must be contra too') ? 'contra_parent'
    : m.endsWith('moves more than 500 accounts') ? 'move_too_large'
    : /has no numbers left under account [0-9a-f-]+$/.test(m) ? 'range_full'
    : m.endsWith('would be nested too deep') || m.endsWith('is nested too deep') ? 'too_deep'
    : m.endsWith('move preview is out of date') ? 'preview_stale'
    : null;
  return code === null ? null : new LedgerInputError(code, m.replace(/^ledger account [0-9a-f-]+ /, ''));
}

function moveIds(entityId: string, accountId: string, parentId: string): void {
  for (const [n, v] of [['entityId', entityId], ['accountId', accountId], ['parentId', parentId]] as const) {
    if (typeof v !== 'string' || !UUID.test(v)) throw new LedgerInputError('bad_id', `${n} is not a uuid`);
  }
}

type PlanRow = { id: string; depth: number; from_number: string; to_number: string; from_nature: string | null; to_nature: string | null };

/**
 * POLY-212 §6: what a move of `accountId` under `parentId` would do, as the signed-in manager (app.ledger_account_move_plan under RLS), then the
 * name check the plan cannot make (F-A): a same-named child of the target is `duplicate`. A refused move throws its code (§6's table); a caller who
 * is not a manager, an unseen account or target, or a malformed id is `not_found`.
 */
export async function moveAccountPreview(tx: Tx, entityId: string, accountId: string, parentId: string): Promise<MovePreview> {
  moveIds(entityId, accountId, parentId);
  return guarded(async () => {
    let plan: PlanRow[];
    try {
      plan = (await tx.execute<PlanRow>(sql`
        SELECT p.id, p.depth, p.from_number, p.to_number, p.from_nature, p.to_nature
          FROM app.ledger_account_move_plan(${entityId}::uuid, ${accountId}::uuid, ${parentId}::uuid) WITH ORDINALITY AS p(id, depth, from_number, to_number, from_nature, to_nature, o)
         ORDER BY p.o`)).rows;
    } catch (e) {
      throw moveRefusal(e) ?? e;
    }
    if (plan.length === 0) throw new LedgerRefused();
    const clash = await tx.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.ledger_account c
       WHERE c.entity_id = ${entityId}::uuid AND c.parent_id = ${parentId}::uuid AND c.id <> ${accountId}::uuid
         AND c.system_key IS NULL AND c.custodial_account_id IS NULL
         AND lower(c.name) = (SELECT lower(a.name) FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid)`);
    if ((clash.rows[0]?.n ?? 0) > 0) throw new LedgerInputError('duplicate', 'an account of that name is already under the target');
    const ends = await tx.execute<{ role: 'account' | 'from' | 'to'; id: string; number: string; name: string }>(sql`
      SELECT 'account' AS role, a.id, a.number, a.name FROM public.ledger_account a WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid
      UNION ALL
      SELECT 'from', f.id, f.number, f.name FROM public.ledger_account a JOIN public.ledger_account f ON f.entity_id = a.entity_id AND f.id = a.parent_id
       WHERE a.entity_id = ${entityId}::uuid AND a.id = ${accountId}::uuid
      UNION ALL
      SELECT 'to', t.id, t.number, t.name FROM public.ledger_account t WHERE t.entity_id = ${entityId}::uuid AND t.id = ${parentId}::uuid`);
    const end = (role: 'account' | 'from' | 'to'): MoveEnd => {
      const r = ends.rows.find((x) => x.role === role);
      if (!r) throw new LedgerRefused();
      return { id: r.id, number: r.number, name: r.name };
    };
    const rows = await namedRows(tx, entityId, plan);
    const from = natureOf(plan[0]!.from_nature);
    const to = natureOf(plan[0]!.to_nature);
    return { account: end('account'), from: end('from'), to: end('to'), rows, nature: from === to ? null : { from, to }, expect: plan.map((p) => p.to_number) };
  });
}

/** The plan's rows with their names, read under RLS; a row the caller cannot see is `not_found`. */
async function namedRows(tx: Tx, entityId: string, plan: { id: string; depth: number; from_number: string; to_number: string }[]): Promise<MoveRow[]> {
  const names = await tx.execute<{ id: string; name: string }>(sql`
    SELECT a.id, a.name FROM public.ledger_account a
     WHERE a.entity_id = ${entityId}::uuid AND a.id IN (${sql.join(plan.map((p) => sql`${p.id}::uuid`), sql`, `)})`);
  const byId = new Map(names.rows.map((r) => [r.id, r.name]));
  return plan.map((p) => {
    const name = byId.get(p.id);
    if (name === undefined) throw new LedgerRefused();
    return { id: p.id, name, depth: p.depth, from: p.from_number, to: p.to_number };
  });
}

/**
 * POLY-212 §2: move `accountId` under `parentId` through app.move_ledger_account. `expect` is the preview's `expect`; numbers that differ now are
 * `preview_stale` and nothing is written. Codes as the preview's, with `duplicate` from the sibling name index, and `busy` for a lock race or a
 * transaction that is not read committed.
 */
export async function moveAccount(tx: Tx, entityId: string, accountId: string, parentId: string, expect: string[]): Promise<MoveDone> {
  moveIds(entityId, accountId, parentId);
  if (!Array.isArray(expect) || expect.some((x) => typeof x !== 'string')) throw new LedgerInputError('invalid', 'expect is a list of numbers');
  return guarded(async () => {
    let done: { id: string; depth: number; from_number: string; to_number: string }[];
    try {
      done = (await tx.execute<{ id: string; depth: number; from_number: string; to_number: string }>(sql`
        SELECT m.id, m.depth, m.from_number, m.to_number
          FROM app.move_ledger_account(${entityId}::uuid, ${accountId}::uuid, ${parentId}::uuid,
                                       ${expect.length === 0 ? sql`ARRAY[]::text[]` : sql`ARRAY[${sql.join(expect.map((x) => sql`${x}`), sql`, `)}]::text[]`})
               WITH ORDINALITY AS m(id, depth, from_number, to_number, o)
         ORDER BY m.o`)).rows;
    } catch (e) {
      throw moveRefusal(e) ?? e;
    }
    return { rows: await namedRows(tx, entityId, done) };
  });
}
