// POLY-225 test seam (process/cairn/reviews/POLY-225/test-seam.md). Sources: ruling.md @ c5a0a87f5 (§1–§6) and security.md (SC1–SC8).
// A search test reaches the build three ways:
//   - the route, POST /api/v1/me/search, through the real hooks (helpers/web-api.ts);
//   - the composer, `search(tx, input)` of @poly/posting, inside a real withSession as the user (repeatable read, as the route runs it);
//   - the statements the composer sent, recorded off pg's Client.prototype.query, replayed under EXPLAIN as poly_app (SC1, SC6).
// Seeding is the product's own routes where one exists (entities, custodial accounts, bank posting, hand entries) and superuser SQL for bank rows.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect } from 'vitest';
import { withSession } from '../../../packages/db/src/index.ts';
import { clientOf } from '../../../packages/db/src/auth.ts';
import { ROOT } from './pg';
import { must } from './sql';
import { api, type Answer } from './web-api';
import { credit, debit, draftOf, one, post, raw, rowRef, type Raw, type User, type World } from './posting';
import { line, posted } from './manual';

export const SEARCH = '/api/v1/me/search';
export type Group = 'accounts' | 'posted' | 'unposted';
export type Input = { q: string; group?: Group };

export type AccountRow = { entityId: string; accountId: string; number: string; name: string; inactive: boolean; custodial: { accountType: string; last4: string | null; institution: string | null } | null; path: string };
export type PostedRow = { entityId: string; kind: 'bank' | 'hand'; id: string; entryId: string; postedDate: string; journalNumber: string; label: string; categories: string[]; memoMatch: string | null; amount: string; signedAmount: string | null; currency: string; bankAccount: string | null };
export type UnpostedRow = { entityId: string; rawTransactionId: string; postedDate: string; payee: string; bankCategory: string | null; amount: string; currency: string; bankAccount: string | null };
export type JournalRow = PostedRow & { live: boolean };
export type SearchAnswer = {
  entities: { id: string; name: string }[];
  accounts: AccountRow[]; posted: PostedRow[]; unposted: UnpostedRow[];
  /** Ruling §6 clarification @ b26fe5721: at most one per searched entity, ordered by entity name then id; [] when none. */
  journalEntry: JournalRow[];
  totals: { accounts: number; posted: number; unposted: number };
};
export const TOP_KEYS = ['accounts', 'entities', 'journalEntry', 'posted', 'totals', 'unposted'];
export const EMPTY_TOTALS = { accounts: 0, posted: 0, unposted: 0 };
/** Ruling §4: the caps without `group`, and with it. */
export const CAP = { accounts: 5, posted: 8, unposted: 5, group: 50 } as const;

// ---------------------------------------------------------------------------- the route
export const searchRoute = (u: User | null, body: unknown, o: { raw?: string; headers?: Record<string, string | null>; signal?: AbortSignal } = {}): Promise<Answer> =>
  api('POST', SEARCH, { handle: u?.handle, body, ...o });
/** A 200 answer's body, failing the test on anything else. */
export async function found(u: User, input: Input): Promise<SearchAnswer> {
  const a = await searchRoute(u, input);
  expect(a.status, a.text).toBe(200);
  return a.body as SearchAnswer;
}

// ---------------------------------------------------------------------------- the composer
type Composer = (tx: unknown, input: Input) => Promise<SearchAnswer>;
/** @poly/posting's `search`; looked up at call time so a build without it fails each test, not the file. */
export async function composer(): Promise<Composer> {
  const mod = (await import('../../../packages/posting/src/index.ts')) as Record<string, unknown>;
  expect(typeof mod.search, '@poly/posting exports search(tx, input) (ruling §6)').toBe('function');
  return mod.search as Composer;
}
export const composerAs = async (u: User, input: Input): Promise<SearchAnswer> => {
  const search = await composer();
  return withSession(u.handle, (tx) => search(tx, input), { isolation: 'repeatable read' });
};

// ---------------------------------------------------------------------------- what was sent to the database
export type Sent = { client: unknown; text: string; values: unknown[] | undefined; name: string | undefined };
const pg: any = createRequire(join(ROOT, 'packages/db/package.json'))('pg');
/** Records every statement any pg client sends until `stop()`. Used around one route call or one composer call. */
export function recordStatements(): { sent: Sent[]; stop: () => void } {
  const sent: Sent[] = [];
  const orig = pg.Client.prototype.query;
  pg.Client.prototype.query = function (this: unknown, ...a: any[]) {
    const q = a[0];
    if (typeof q === 'string') sent.push({ client: this, text: q, values: Array.isArray(a[1]) ? a[1] : undefined, name: undefined });
    else if (q && typeof q.text === 'string') sent.push({ client: this, text: q.text, values: q.values ?? (Array.isArray(a[1]) ? a[1] : undefined), name: q.name });
    return orig.apply(this, a);
  };
  return { sent, stop: () => { pg.Client.prototype.query = orig; } };
}
/** The statements of the one transaction that ran `marker` (the search's own session), from its BEGIN to its COMMIT or ROLLBACK. */
export function transactionOf(sent: Sent[], marker: RegExp): Sent[] {
  const at = sent.findIndex((s) => marker.test(s.text));
  expect(at, `a statement matching ${marker} was sent`).toBeGreaterThanOrEqual(0);
  const client = sent[at]!.client;
  const mine = sent.filter((s) => s.client === client);
  const i = mine.indexOf(sent[at]!);
  let b = i;
  while (b > 0 && !/^\s*BEGIN/i.test(mine[b]!.text)) b--;
  let e = i;
  while (e < mine.length - 1 && !/^\s*(COMMIT|ROLLBACK)/i.test(mine[e]!.text)) e++;
  return mine.slice(b, e + 1);
}
/** The composer's statements as `u` (route's isolation), with its answer. Only statements after the session's own setup are kept. */
export async function composerStatements(u: User, input: Input): Promise<{ answer: SearchAnswer; sent: Sent[] }> {
  const search = await composer();
  return withSession(u.handle, async (tx) => {
    const c: any = clientOf(tx as never);
    const sent: Sent[] = [];
    const orig = c.query;
    c.query = function (this: unknown, ...a: any[]) {
      const q = a[0];
      if (typeof q === 'string') sent.push({ client: c, text: q, values: Array.isArray(a[1]) ? a[1] : undefined, name: undefined });
      else if (q && typeof q.text === 'string') sent.push({ client: c, text: q.text, values: q.values ?? (Array.isArray(a[1]) ? a[1] : undefined), name: q.name });
      return orig.apply(this, a);
    };
    try { return { answer: await search(tx, input), sent }; } finally { c.query = orig; }
  }, { isolation: 'repeatable read' });
}
/** Ruling §3's match statements: every statement after the entity list read (statement 3). */
export const matchStatements = (sent: Sent[]): Sent[] => {
  const at = sent.findIndex((s) => /\bpublic\.entity\b/.test(s.text) && /purged_at\s+IS\s+NULL/i.test(s.text));
  return at < 0 ? [] : sent.slice(at + 1);
};
/**
 * The composer's searched statements, each planned in the composer's own transaction just before it runs: `EXPLAIN (ANALYZE, FORMAT JSON)`
 * on the same client, so the plan sees exactly the settings the build set there (statement_timeout, enable_seqscan, jit) and the same
 * snapshot. A searched statement is one after the entity list that names a searched table.
 */
export async function composerPlans(u: User, input: Input): Promise<{ answer: SearchAnswer; plans: { text: string; plan: any }[] }> {
  const search = await composer();
  return withSession(u.handle, async (tx) => {
    const c: any = clientOf(tx as never);
    const plans: { text: string; plan: any }[] = [];
    let listed = false;
    const orig = c.query;
    c.query = async function (this: unknown, ...a: any[]) {
      const q = a[0];
      const text: string | undefined = typeof q === 'string' ? q : q?.text;
      const values: unknown[] | undefined = typeof q === 'string' ? (Array.isArray(a[1]) ? a[1] : undefined) : (q?.values ?? (Array.isArray(a[1]) ? a[1] : undefined));
      if (text && listed && /\b(raw_transaction|draft|journal_entry|journal_line|ledger_account|custodial_account)\b/.test(text)) {
        const r = await orig.call(c, `EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, values ?? []);
        const p = r.rows[0]['QUERY PLAN'];
        plans.push({ text, plan: (typeof p === 'string' ? JSON.parse(p) : p)[0].Plan });
      }
      if (text && /\bpublic\.entity\b/.test(text) && /purged_at\s+IS\s+NULL/i.test(text)) listed = true;
      return orig.apply(this, a);
    };
    try { return { answer: await search(tx, input), plans }; } finally { c.query = orig; }
  }, { isolation: 'repeatable read' });
}
/** `EXPLAIN (ANALYZE, FORMAT JSON)` of one recorded statement, as `u` through withSession (poly_app, under the policy). */
export async function planAs(u: User, s: Sent): Promise<any> {
  return withSession(u.handle, async (tx) => {
    const c: any = clientOf(tx as never);
    const r = await c.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${s.text}`, s.values ?? []);
    const plan = r.rows[0]['QUERY PLAN'];
    return (typeof plan === 'string' ? JSON.parse(plan) : plan)[0].Plan;
  }, { isolation: 'repeatable read' });
}
export type ScanNode = { type: string; relation: string; read: number; perLoop: number };
/**
 * Every scan node of a plan with its relation and the rows it read (returned plus removed by filter or recheck): `read` over all loops,
 * `perLoop` in one (EXPLAIN's row counts are per loop), so an inner scan repeated per outer row is not counted as one wide read.
 */
export function scansOf(plan: any, out: ScanNode[] = []): ScanNode[] {
  if (plan['Relation Name']) {
    const loops = plan['Actual Loops'] ?? 1;
    const perLoop = (plan['Actual Rows'] ?? 0) + (plan['Rows Removed by Filter'] ?? 0) + (plan['Rows Removed by Index Recheck'] ?? 0);
    out.push({ type: plan['Node Type'], relation: plan['Relation Name'], read: perLoop * loops, perLoop });
  }
  for (const p of plan.Plans ?? []) scansOf(p, out);
  return out;
}

// ---------------------------------------------------------------------------- seeding
const lit = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);
/** Seat an existing user in another world's entity. */
export const seat = (w: World, u: User, role: 'viewer' | 'manager' | 'owner'): void => {
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', '${role}')`, w.db);
};
/** A custodial account made through the product route, with its last four; returns the custodial id and its ledger account. */
export async function custodialWith(w: World, name: string, institution: string, accountType: string, numberLast4: string | null): Promise<{ custodial: string; account: string }> {
  const r = await api('POST', `/api/v1/entities/${w.e}/custodial-accounts`, { handle: w.owner.handle, body: { name, institution, accountType, ...(numberLast4 === null ? {} : { numberLast4 }) } });
  expect(r.status, r.text).toBe(201);
  const account = one(w.db, `SELECT id FROM public.ledger_account WHERE custodial_account_id = '${r.body.id}' ORDER BY number LIMIT 1`);
  return { custodial: r.body.id, account };
}
/** A category made through the product route under the group with this system_key. */
export async function category(w: World, groupKey: string, name: string, taxTag = 'not_deductible'): Promise<string> {
  const parent = one(w.db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = '${groupKey}'`);
  const r = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.owner.handle, body: { parentId: parent, name, taxTag } });
  expect(r.status, r.text).toBe(201);
  return r.body.id;
}
/** A bank row still waiting for review (status unposted), with a bank category and a bank memo the search must never read. */
export const waiting = (w: World, payee: string, o: { date?: string; amount?: string; memo?: string | null; providerCategory?: string | null } = {}): Raw =>
  raw(w, { payee, date: o.date ?? '2026-09-11', amount: o.amount ?? '-3.00', memo: o.memo ?? null, providerCategory: o.providerCategory ?? null });
/** A bank row posted through the product (POST …/drafts/post), one line on `offset` carrying `lineMemo`; `memo` becomes the entry's description. */
export async function postedBank(w: World, payee: string, o: { date?: string; amount?: string; memo?: string | null; lineMemo?: string | null; offset?: string; as?: User } = {}): Promise<{ raw: Raw; entryId: string; journalNumber: string }> {
  const r = raw(w, { payee, date: o.date ?? '2026-09-10', amount: o.amount ?? '-12.00' });
  const abs = r.amount.startsWith('-') ? r.amount.slice(1) : r.amount;
  const leg = r.amount.startsWith('-') ? debit(o.offset ?? w.expenses, abs, o.lineMemo ?? null) : credit(o.offset ?? w.expenses, abs, o.lineMemo ?? null);
  const a = await post(w, o.as ?? w.manager, { rows: [rowRef(r)], lines: [leg], ...(o.memo === undefined ? {} : { memo: o.memo }) });
  expect(a.body?.status, a.text).toBe('posted');
  const entryId = draftOf(w.db, r.id)!.entryId!;
  return { raw: r, entryId, journalNumber: one(w.db, `SELECT journal_number::text FROM public.journal_entry WHERE id = '${entryId}'`) };
}
/** A hand entry through the product route (kind 'entry'), its description and one memo on the debit line. */
export const handEntry = (w: World, description: string, o: { date?: string; memo?: string | null; amount?: string; debit?: string; credit?: string } = {}) =>
  posted(w, [line(o.debit ?? w.expenses, 'debit', o.amount ?? '10.00', o.memo ?? null), line(o.credit ?? w.suspense, 'credit', o.amount ?? '10.00')], { date: o.date ?? '2026-09-05', description });
export const entityName = (w: World): string => one(w.db, `SELECT name FROM public.entity WHERE id = '${w.e}'`);
/** The caller's own Person: hooks.server.ts provisions it on every request's first load, so a route answer's entities always hold it. */
export const ownPerson = (db: string, u: User): string => one(db, `SELECT id FROM public.entity WHERE self_user_id = '${u.id}'`);
/**
 * A reconciliation adjustment on the world's checking account (POLY-216 route kind 'adjustment'; fedWorld's feed starts 2000-01-01, so F2
 * admits it). Its reason is the entry's description, so search finds it by a word of the reason. Posted reads its one linked leg: signed,
 * debit positive (an increase on cash is a debit).
 */
export async function adjusted(w: World, reason: string, o: { direction?: 'increase' | 'decrease'; amount?: string; date?: string } = {}): Promise<{ entryId: string; journalNumber: string }> {
  const r = await api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: w.manager.handle, body: {
    kind: 'adjustment', custodialAccountId: w.custodial, direction: o.direction ?? 'increase', amount: o.amount ?? '25.00', postingDate: o.date ?? '2026-09-06', reason, offsetAccountId: null } });
  expect(r.status, `fixture: adjustment ${r.text}`).toBe(201);
  return { entryId: r.body.entryId as string, journalNumber: String(r.body.journalNumber) };
}

// ---------------------------------------------------------------------------- plants (SC1): committed in the file's own database, dropped after
export const PLANT_TABLES = ['journal_entry', 'raw_transaction', 'ledger_account', 'journal_line', 'custodial_account', 'entity'] as const;
export function plantOpenPolicies(db: string, tables: readonly string[] = PLANT_TABLES): void {
  must(tables.map((t) => `CREATE POLICY qa_plant_open ON public.${t} FOR SELECT TO poly_app USING (true);`).join('\n'), db);
}
export function dropOpenPolicies(db: string, tables: readonly string[] = PLANT_TABLES): void {
  must(tables.map((t) => `DROP POLICY IF EXISTS qa_plant_open ON public.${t};`).join('\n'), db);
}
export { lit };
