// The import writer (POLY-196 ruling §5; ARCH §2.3). `validateRows` checks every row the sandbox returned, before anything is written;
// `writeRows` is the only module that inserts into raw_transaction and raw_transaction_payload (layer test). Payee and memo are cleaned
// before the ordinal and the hash, then refused (never cut) over their caps; an empty payee is kept (Addendum 1 b). CleanRow is built field by field: no spread, no prototype keys.
import { sql, type Tx } from '@poly/db';
import { ACCOUNT_REF_MAX, CATEGORY_MAX, MEMO_MAX, PAYEE_MAX, PAYLOAD_MAX_BYTES, PAYLOAD_MAX_DEPTH, TXN_ID_MAX } from '@poly/parse';
import type { Range } from './adapter.ts';
import type { RowRefusal } from './failure.ts';
import { canonicalAmount, dedupHash, normalizePayee } from './hash.ts';
import { cleanBankText, hasControl } from './text.ts';

export { ACCOUNT_REF_MAX, CATEGORY_MAX, MEMO_MAX, PAYEE_MAX, PAYLOAD_MAX_BYTES, PAYLOAD_MAX_DEPTH, TXN_ID_MAX };
export type { RowRefusal };

/** What was asked of the sandbox: the account, and the range (null for a file upload, POLY-77). */
export interface RowAsk {
  accountRef: string;
  range: Range | null;
}

/** A row the writer accepted: cleaned, typed, with no key it did not set. */
export interface CleanRow {
  /** The ref asked for; a row for any other account was refused (row_account). */
  providerAccountRef: string;
  postedDate: string;
  amount: string;
  currency: string;
  payee: string;
  /** Empty is stored as NULL. */
  memo: string;
  providerTxnId: string | null;
  /** Cleaned, cut to 100 and trimmed, as before the sandbox; null when absent or empty. */
  providerCategory: string | null;
  payload: Record<string, unknown>;
}

export type RowCheck = { ok: true; rows: CleanRow[] } | { ok: false; code: RowRefusal; refused: number; first: { index: number; field: string | null } };

const REQUIRED = ['providerAccountRef', 'postedDate', 'amount', 'currency', 'payee', 'memo', 'providerTxnId', 'payload'] as const;
const KNOWN = new Set<string>([...REQUIRED, 'providerCategory']);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const AMOUNT = /^[+-]?\d{1,16}(\.\d{1,4})?$/;
const CURRENCY = /^[A-Z]{3}$/;

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};
/** No lone surrogate: a paired one matches as one code point, never as Cs. */
const wellFormed = (s: string): boolean => !/\p{Cs}/u.test(s);
const codePoints = (s: string): number => {
  let n = 0;
  for (const _ of s) n++;
  return n;
};
const isCalendarDate = (s: string): boolean => {
  const m = DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
};

/**
 * A payload value: JSON types only, every key and string well-formed and free of U+0000, and at most 32 nested objects or arrays (a scalar
 * adds no depth). The walk stops at the 33rd container, so a 10,000-deep payload is refused, never a RangeError.
 */
function payloadOk(v: unknown, depth: number): boolean {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return wellFormed(v) && !v.includes('\u0000');
  if (depth > PAYLOAD_MAX_DEPTH) return false;
  if (Array.isArray(v)) return v.every((x) => payloadOk(x, depth + 1));
  if (!isPlainObject(v)) return false;
  for (const k of Object.keys(v)) {
    if (!wellFormed(k) || k.includes('\u0000')) return false;
    if (!payloadOk(v[k], depth + 1)) return false;
  }
  return true;
}

type One = { ok: true; row: CleanRow } | { ok: false; code: RowRefusal; field: string | null };
const refuse = (code: RowRefusal, field: string | null): One => ({ ok: false, code, field });

function checkRow(v: unknown, ask: RowAsk): One {
  if (!isPlainObject(v)) return refuse('row_shape', null);
  // An unknown key is named in the result; the log line keeps a field only when it is one of this module's own names (its schema's enum).
  for (const k of Object.keys(v)) if (!KNOWN.has(k)) return refuse('row_shape', k);
  for (const k of REQUIRED) if (!Object.hasOwn(v, k)) return refuse('row_shape', k);
  for (const k of ['providerAccountRef', 'postedDate', 'amount', 'currency', 'payee', 'memo'] as const) if (typeof v[k] !== 'string') return refuse('row_shape', k);
  if (v.providerTxnId !== null && typeof v.providerTxnId !== 'string') return refuse('row_shape', 'providerTxnId');
  if (Object.hasOwn(v, 'providerCategory') && typeof v.providerCategory !== 'string') return refuse('row_shape', 'providerCategory');

  const ref = v.providerAccountRef as string;
  const postedDate = v.postedDate as string;
  const amount = v.amount as string;
  const currency = v.currency as string;
  const txnId = v.providerTxnId as string | null;
  const category = Object.hasOwn(v, 'providerCategory') ? (v.providerCategory as string) : null;
  // Every string well-formed (no lone surrogate) before any is compared or cleaned.
  for (const [k, s] of [['providerAccountRef', ref], ['postedDate', postedDate], ['amount', amount], ['currency', currency], ['payee', v.payee], ['memo', v.memo], ['providerTxnId', txnId], ['providerCategory', category]] as const) {
    if (typeof s === 'string' && !wellFormed(s)) return refuse('row_field', k);
  }
  if (codePoints(ref) > ACCOUNT_REF_MAX || ref !== ask.accountRef) return refuse('row_account', 'providerAccountRef');
  if (!isCalendarDate(postedDate)) return refuse('row_field', 'postedDate');
  if (ask.range === null) {
    const y = Number(postedDate.slice(0, 4));
    if (y < 1900 || y > 2199) return refuse('row_field', 'postedDate');
  } else if (postedDate < ask.range.from || postedDate > ask.range.to) return refuse('row_range', 'postedDate');
  if (!AMOUNT.test(amount)) return refuse('row_field', 'amount');
  if (!CURRENCY.test(currency)) return refuse('row_field', 'currency');
  // SC8: cleaned with no cut (Infinity), then the code-point test: an over-long payee is refused, never cut.
  const payee = cleanBankText(v.payee as string, Infinity);
  if (codePoints(payee) > PAYEE_MAX) return refuse('row_field', 'payee');
  const memo = cleanBankText(v.memo as string, Infinity);
  if (codePoints(memo) > MEMO_MAX) return refuse('row_field', 'memo');
  if (txnId !== null && (txnId === '' || codePoints(txnId) > TXN_ID_MAX || hasControl(txnId))) return refuse('row_field', 'providerTxnId');
  const payload = v.payload;
  if (!isPlainObject(payload) || !payloadOk(payload, 1)) return refuse('row_field', 'payload');
  if (new TextEncoder().encode(JSON.stringify(payload)).length > PAYLOAD_MAX_BYTES) return refuse('row_field', 'payload');
  const cat = category === null ? '' : cleanBankText(category, CATEGORY_MAX).trim();
  return {
    ok: true,
    row: { providerAccountRef: ref, postedDate, amount, currency, payee, memo, providerTxnId: txnId, providerCategory: cat === '' ? null : cat, payload },
  };
}

/** Every row checked; on any refusal, the first refused row's code, the count of refused rows, and that row's index and field. Pure. */
export function validateRows(rows: unknown[], ask: RowAsk): RowCheck {
  const out: CleanRow[] = [];
  let refused = 0;
  let first: { code: RowRefusal; index: number; field: string | null } | null = null;
  // Addendum 1 (a): a provider txn id seen earlier in the same answer refuses every later occurrence.
  const ids = new Set<string>();
  rows.forEach((v, index) => {
    let r = checkRow(v, ask);
    if (r.ok && r.row.providerTxnId !== null) {
      if (ids.has(r.row.providerTxnId)) r = refuse('row_duplicate', 'providerTxnId');
      else ids.add(r.row.providerTxnId);
    }
    if (r.ok) out.push(r.row);
    else {
      refused++;
      first ??= { code: r.code, index, field: r.field };
    }
  });
  if (first === null) return { ok: true, rows: out };
  const f = first as { code: RowRefusal; index: number; field: string | null };
  return { ok: false, code: f.code, refused, first: { index: f.index, field: f.field } };
}

type Row = Record<string, unknown>;

/**
 * One account's accepted rows, on the run's transaction: the ordinal (only for rows with no provider txn id, in answer order), the hash, and
 * INSERT … ON CONFLICT (entity_id, dedup_hash) DO NOTHING (K26). `inserted` comes from RETURNING, never from the input.
 */
export async function writeRows(tx: Tx, scope: { entityId: string; connectionId: string }, batchId: string, accountId: string, rows: CleanRow[]): Promise<{ read: number; inserted: number }> {
  const { entityId, connectionId } = scope;
  const seen = new Map<string, number>();
  let inserted = 0;
  for (const t of rows) {
    let ordinal = 0;
    if (t.providerTxnId === null) {
      const key = JSON.stringify([t.postedDate, canonicalAmount(t.amount), normalizePayee(t.payee)]);
      ordinal = seen.get(key) ?? 0;
      seen.set(key, ordinal + 1);
    }
    const hash = Buffer.from(
      t.providerTxnId !== null
        ? dedupHash({ providerAccountId: accountId, providerTxnId: t.providerTxnId })
        : dedupHash({ providerAccountId: accountId, providerTxnId: null, postedDate: t.postedDate, amount: t.amount, payee: t.payee, ordinal }),
    );
    const row = (await tx.execute(sql`INSERT INTO public.raw_transaction
        (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, provider_category, memo, provider_txn_id, dedup_hash)
      VALUES (${entityId}, ${connectionId}, ${batchId}, ${accountId}, ${t.postedDate}, ${t.amount}, ${t.currency}, ${t.payee}, ${t.providerCategory}, ${t.memo === '' ? null : t.memo}, ${t.providerTxnId}, ${hash})
      ON CONFLICT (entity_id, dedup_hash) DO NOTHING RETURNING id`)).rows as Row[];
    if (row.length === 0) continue;
    inserted++;
    await tx.execute(sql`INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload)
      VALUES (${row[0]!.id as string}, ${entityId}, ${JSON.stringify(t.payload)}::jsonb)`);
  }
  return { read: rows.length, inserted };
}
