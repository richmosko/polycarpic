// Header search (POLY-225 ruling §1, §3, §5; seceng SC1, SC2, SC7, SC8). The query becomes letter-and-digit tokens before any statement; the
// read runs in the caller's repeatable-read transaction: the timeouts, then the membership array from app.visible_entities(), then each group
// with that array bound besides the policy. No entity id comes from the client and the server chooses none. A read and nothing else; no
// statement here names raw_transaction_payload or selects raw_transaction.memo, and nothing differs by role.
import { sql, type Tx } from '@poly/db';
import { searchAccounts, searchJournal, searchPosted, type Found, type SearchAccountHit, type SearchJournalHit, type SearchMatch, type SearchPostedHit } from '@poly/ledger';
import { decimalOf, scaled } from './checks.ts';
import { BANK_TEXT_MAX, payeeOf } from './list.ts';
import { cleanBankText } from './text.ts';

export type SearchGroup = 'accounts' | 'posted' | 'unposted';
export interface SearchInput {
  q: string;
  group?: SearchGroup | undefined;
}

/** Without `group`, each group's first rows; with it, that group alone up to `group`. */
export const SEARCH_LIMITS = { accounts: 5, posted: 8, unposted: 5, group: 50 } as const;
/** The per-statement limit, set transaction-local as the read's first statement (written there as the literal '3000', ruling §3). */
export const SEARCH_TIMEOUT_MS = 3000;
const MAX_TOKENS = 8;
const MAX_TOKEN_CHARS = 32;
/** Ruling §1: a whole query that is a Journal ID. */
export const JOURNAL_ID = /^je-?0*([0-9]{1,18})$/i;
const CATEGORY_MAX = 100;

export type SearchAccountRow = SearchAccountHit;
type Shown<H> = Omit<H, 'memoMatches'> & { memoMatch: string | null };
export type SearchPostedRow = Shown<SearchPostedHit>;
/** `live` false (a reversal, or reversed) opens in the General Ledger at #je-<n>; live opens as its posted row. */
export type SearchJournalRow = Shown<SearchJournalHit>;
export interface SearchUnpostedRow {
  entityId: string;
  rawTransactionId: string;
  postedDate: string;
  payee: string;
  bankCategory: string | null;
  amount: string;
  currency: string;
  bankAccount: string | null;
}
export interface SearchAnswer {
  entities: { id: string; name: string }[];
  accounts: SearchAccountRow[];
  posted: SearchPostedRow[];
  unposted: SearchUnpostedRow[];
  /** Ruling §1: at most one per searched entity, ordered by entity name then id; empty when none. */
  journalEntry: SearchJournalRow[];
  totals: { accounts: number; posted: number; unposted: number };
}

export type SearchQuery = { kind: 'words'; tokens: string[]; prefix: string } | { kind: 'journal'; number: string };

/** The query text as the route checks its length: NFKC, then trimmed. */
export const normalizeQuery = (q: string): string => q.normalize('NFKC').trim();

/**
 * SC8: NFKC, a Journal ID when the whole query is one, else at most 8 tokens of letters and digits, each cut to 32 characters. Null when no
 * token is left: the answer is then empty and no statement runs.
 */
export function searchQuery(q: string): SearchQuery | null {
  const text = normalizeQuery(q);
  const je = JOURNAL_ID.exec(text);
  if (je) return { kind: 'journal', number: je[1]! };
  const tokens = searchTokens(text);
  // The prefix is a bound parameter too; Postgres text takes no NUL, so control and format characters are dropped from it.
  return tokens.length === 0 ? null : { kind: 'words', tokens, prefix: text.replace(/[\p{Cc}\p{Cf}]/gu, '').toLowerCase() };
}

/** SC8's tokens: NFKC, split on anything not a letter or digit, at most 8, each cut to 32 characters (code points). */
export const searchTokens = (q: string): string[] =>
  q
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0)
    .slice(0, MAX_TOKENS)
    .map((t) => [...t].slice(0, MAX_TOKEN_CHARS).join(''));

/** `tok1:* & tok2:*`: word prefixes, AND across words; null for no token. A token holds only letters and digits, so no operator reaches the parser. */
export const tsqueryOf = (tokens: readonly string[]): string | null => (tokens.length === 0 ? null : tokens.map((t) => `${t}:*`).join(' & '));

const money = (amount: string): string => decimalOf(scaled(amount)!);
const empty = (entities: SearchAnswer['entities']): SearchAnswer => ({ entities, accounts: [], posted: [], unposted: [], journalEntry: [], totals: { accounts: 0, posted: 0, unposted: 0 } });

/** Not posted yet: unposted bank rows whose payee matches, newest first, then payee, amount, id. */
async function searchUnposted(tx: Tx, entityIds: readonly string[], m: SearchMatch, limit: number): Promise<Found<SearchUnpostedRow>> {
  const res = await tx.execute<{ entity_id: string; id: string; posted_date: string; payee: string; provider_category: string | null; amount: string; currency: string; bank_account: string; total: string }>(sql`
    SELECT r.entity_id, r.id, r.posted_date::text, r.payee, r.provider_category, r.amount::text, r.currency, coalesce(c.name, p.name) AS bank_account,
           count(*) OVER ()::text AS total
      FROM public.raw_transaction r
      JOIN public.provider_account p ON p.entity_id = ANY(${sql.param([...entityIds])}::uuid[]) AND p.entity_id = r.entity_id AND p.id = r.provider_account_id
      LEFT JOIN public.custodial_account c ON c.entity_id = ANY(${sql.param([...entityIds])}::uuid[]) AND c.entity_id = r.entity_id AND c.id = p.custodial_account_id
     WHERE r.entity_id = ANY(${sql.param([...entityIds])}::uuid[]) AND r.status = 'unposted'
       AND r.payee_search @@ to_tsquery('simple'::regconfig, ${m.tsquery})
     ORDER BY r.posted_date DESC, r.payee, r.amount, r.id
     LIMIT ${limit}`);
  return {
    total: Number(res.rows[0]?.total ?? 0),
    rows: res.rows.map((r) => ({
      entityId: r.entity_id,
      rawTransactionId: r.id,
      postedDate: r.posted_date,
      payee: payeeOf(r.payee),
      bankCategory: r.provider_category === null ? null : cleanBankText(r.provider_category, CATEGORY_MAX) || null,
      amount: money(r.amount),
      currency: r.currency,
      bankAccount: r.bank_account,
    })),
  };
}

const same = (a: string, b: string): boolean => cleanBankText(a, BANK_TEXT_MAX).toLowerCase() === cleanBankText(b, BANK_TEXT_MAX).toLowerCase();

/**
 * The row as shown. memoMatch (ruling §6 clarifications @ cbdef5e95): the first matching line memo, in line order, that differs from the row's
 * label after the same cleaning and ignoring case; else null (a bank line's memo is often the payee itself).
 */
function clean<H extends SearchPostedHit>({ memoMatches, ...h }: H): Shown<H> {
  const shown = memoMatches.find((m) => !same(m, h.label));
  return {
    ...h,
    label: h.kind === 'bank' ? payeeOf(h.label) : h.label,
    memoMatch: shown === undefined ? null : cleanBankText(shown, BANK_TEXT_MAX) || null,
    amount: money(h.amount),
    signedAmount: h.signedAmount === null ? null : money(h.signedAmount),
  } as Shown<H>;
}

/**
 * One search, on a transaction from withSession(handle, fn, { isolation: 'repeatable read' }). Statement order (ruling §3): the timeouts, the
 * membership array, the entity list, then each group with the array bound. SC2: no visible entity, no match statement.
 */
export async function search(tx: Tx, input: SearchInput): Promise<SearchAnswer> {
  const query = searchQuery(input.q);
  if (query === null) return empty([]);
  // Addendum 1: the planner settings, transaction-local and for search only, in the same first statement as the 3 s limit.
  await tx.execute(
    sql`SELECT pg_catalog.set_config('statement_timeout', '3000', true), pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)`,
  );
  const visible = (await tx.execute<{ ids: string[] | null }>(sql`SELECT app.visible_entities() AS ids`)).rows[0]?.ids ?? [];
  if (visible.length === 0) return empty([]);
  const entities = (
    await tx.execute<{ id: string; name: string }>(sql`
      SELECT id, name FROM public.entity WHERE id = ANY(${sql.param(visible)}::uuid[]) AND purged_at IS NULL ORDER BY name, id`)
  ).rows.map((r) => ({ id: r.id, name: r.name }));
  if (entities.length === 0) return empty([]);
  const ids = entities.map((e) => e.id);
  const out = empty(entities);
  if (query.kind === 'journal') {
    out.journalEntry = (await searchJournal(tx, ids, query.number)).map(clean);
    return out;
  }
  const m: SearchMatch = { tsquery: tsqueryOf(query.tokens)!, prefix: query.prefix };
  const want = (g: SearchGroup) => input.group === undefined || input.group === g;
  const limitOf = (g: SearchGroup) => (input.group === undefined ? SEARCH_LIMITS[g] : SEARCH_LIMITS.group);
  if (want('accounts')) {
    const a = await searchAccounts(tx, ids, m, limitOf('accounts'));
    out.accounts = a.rows;
    out.totals.accounts = a.total;
  }
  if (want('posted')) {
    const p = await searchPosted(tx, ids, m, limitOf('posted'));
    out.posted = p.rows.map((h) => clean(h));
    out.totals.posted = p.total;
  }
  if (want('unposted')) {
    const u = await searchUnposted(tx, ids, m, limitOf('unposted'));
    out.unposted = u.rows;
    out.totals.unposted = u.total;
  }
  return out;
}
