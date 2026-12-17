// POLY-238 test seam: the reads behind the Dashboard, General Ledger (chart and an account's register) and Transactions pages, reached the
// way a request reaches them: the real root layout load, then the page's load, every streamed promise settled. Nothing is mocked.
//
// recordPage() watches every statement any pg client sends while a visit runs (pg's Client.prototype.query), with the source line that
// sent it (the nearest packages/ or apps/ frame outside packages/db). With `explain`, each read of a public table is planned on the same
// client just before it runs: `EXPLAIN (ANALYZE, FORMAT JSON)` in the page's own transaction, so the plan sees the settings the build set
// there and the same snapshot. Each such read and each write also records the transaction's enable_seqscan and jit at that moment.
//
// pageWorld() is the fixture: the page's entity (own rows), a second entity the caller holds a viewer seat in with as many rows (the policy
// shows it and the page's entity filter leaves it out, so a dropped filter reads more), and three foreign entities with no seat.
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { join, relative } from 'node:path';
import { expect } from 'vitest';
import { withSession } from '../../../packages/db/src/index.ts';
import { clientOf } from '../../../packages/db/src/auth.ts';
import { generatePersonaRows, persona1 } from '../../../packages/import/src/personas/index.ts';
import { ANALYZE_ALL, bulkRows, WATCHED } from './bulk-rows';
import { fedWorld } from './feeds';
import { ROOT } from './pg';
import { must } from './sql';
import { count, one, type User, type World } from './posting';
import { handEntry, postedBank, seat, waiting } from './search';

export { WATCHED };

// ---------------------------------------------------------------------------- the pages
export type Page = 'dashboard' | 'general-ledger' | 'register' | 'transactions' | 'transactions-posted';
export const PAGES: Page[] = ['dashboard', 'general-ledger', 'register', 'transactions', 'transactions-posted'];

async function settle(v: unknown): Promise<unknown> {
  if (v instanceof Promise) return settle(await v);
  if (Array.isArray(v)) return Promise.all(v.map(settle));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await settle(x)])));
  return v;
}

export type Target = { entity: string; account: string; postedRaw: string };

/** One visit: the root layout load, then the page's load with every streamed promise settled. Returns the page data as sent. */
export async function visitPage(u: User, page: Page, t: Target): Promise<unknown> {
  const { load: layoutLoad } = (await import('../../../apps/web/src/routes/+layout.server.ts')) as any;
  const { ENTITY_HINT } = await import('../../../apps/web/src/lib/shell/shell-data.ts');
  const mod: any =
    page === 'dashboard' ? await import('../../../apps/web/src/routes/dashboard/+page.server.ts')
    : page === 'general-ledger' ? await import('../../../apps/web/src/routes/general-ledger/+page.server.ts')
    : page === 'register' ? await import('../../../apps/web/src/routes/general-ledger/accounts/[accountId]/+page.server.ts')
    : await import('../../../apps/web/src/routes/transactions/+page.server.ts');
  const path = page === 'dashboard' ? '/dashboard' : page === 'general-ledger' ? '/general-ledger' : page === 'register' ? `/general-ledger/accounts/${t.account}` : '/transactions';
  const url = new URL(`https://app.qa.test${path}?entity=${t.entity}${page === 'transactions-posted' ? `&posted=${t.postedRaw}` : ''}`);
  const event = {
    locals: { handle: u.handle, session: { user: { id: u.id, name: u.name, image: null }, expiresAt: new Date(Date.now() + 3_600_000) } },
    url, cookies: { get: (name: string) => (name === ENTITY_HINT ? t.entity : undefined) },
    params: page === 'register' ? { accountId: t.account } : {}, depends: () => {}, setHeaders: () => {},
  };
  const layout = await layoutLoad(event);
  return settle(await mod.load({ ...event, parent: async () => layout }));
}

// ---------------------------------------------------------------------------- what was sent
export type Settings = { enable_seqscan: string; jit: string };
export type Stmt = {
  /** The pg client (a small number per client seen) and its transaction count (1 for the first BEGIN it sent). */
  client: number; tx: number;
  text: string; values: unknown[] | undefined;
  /** `path:line fn` of the nearest frame in packages/ or apps/ outside packages/db; then the next one up. */
  site: string; caller: string;
  kind: 'read' | 'write' | 'other';
  /** A read of a public table, with `explain`: its plan, run in the same transaction just before the statement. */
  plan?: any;
  /** At a read of a public table (with `explain`) or a write: the transaction's settings just before it ran. */
  settings?: Settings;
  /** Wall time of the statement itself (not its plan), ms. */
  ms?: number;
};

const pg: any = createRequire(join(ROOT, 'packages/db/package.json'))('pg');
const READ = /^\s*(?:SELECT|WITH)\b/i;
const WRITE = /^\s*(?:INSERT|UPDATE|DELETE|MERGE)\b|^\s*WITH\b[\s\S]*\b(?:INSERT\s+INTO|UPDATE\s+public\.|DELETE\s+FROM)\b/i;
const PUBLIC = /\bpublic\.[a-z_]+/i;

function sites(stack: string): [string, string] {
  const frames = stack.split('\n').slice(1).map((l) => l.trim())
    .filter((l) => !l.includes('node_modules') && !l.includes('/tests/') && !l.includes('/packages/db/src/') && /\/(packages|apps)\//.test(l));
  const fmt = (l: string | undefined) => {
    if (!l) return '?';
    const m = /at (?:async )?(?:(\S+) \()?(.+?):(\d+):\d+\)?$/.exec(l);
    return m ? `${relative(ROOT, m[2]!.replace(/^file:\/\//, ''))}:${m[3]} ${m[1] ?? ''}`.trim() : l;
  };
  return [fmt(frames[0]), fmt(frames[1])];
}

/** Runs `fn` with every statement recorded; with `explain`, each public-table read is planned in its own transaction first. */
export async function recordPage<T>(fn: () => Promise<T>, o: { explain: boolean; buffers?: boolean }): Promise<{ result: T; stmts: Stmt[] }> {
  const stmts: Stmt[] = [];
  const ids = new WeakMap<object, number>();
  const txs = new Map<number, number>();
  const orig = pg.Client.prototype.query;
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 60;
  const probe = async (c: any): Promise<Settings> =>
    (await orig.call(c, "SELECT pg_catalog.current_setting('enable_seqscan') AS enable_seqscan, pg_catalog.current_setting('jit') AS jit")).rows[0];
  pg.Client.prototype.query = function (this: any, ...a: any[]) {
    const q = a[0];
    const text: string | undefined = typeof q === 'string' ? q : typeof q?.text === 'string' ? q.text : undefined;
    if (text === undefined || typeof a[a.length - 1] === 'function' || typeof q?.submit === 'function') return orig.apply(this, a);
    if (!ids.has(this)) ids.set(this, ids.size + 1);
    const client = ids.get(this)!;
    if (/^\s*BEGIN\b/i.test(text)) txs.set(client, (txs.get(client) ?? 0) + 1);
    const values: unknown[] | undefined = typeof q === 'string' ? (Array.isArray(a[1]) ? a[1] : undefined) : (q.values ?? (Array.isArray(a[1]) ? a[1] : undefined));
    const [site, caller] = sites(new Error().stack ?? '');
    // a leading SQL comment (`-- ...` or `/* ... */`) does not hide a statement's kind (POLY-244: chartBalances opens with one and went unplanned)
    const bare = text.replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, '');
    const kind: Stmt['kind'] = WRITE.test(bare) ? 'write' : READ.test(bare) && PUBLIC.test(bare) ? 'read' : 'other';
    const s: Stmt = { client, tx: txs.get(client) ?? 0, text, values, site, caller, kind };
    stmts.push(s);
    const self = this;
    if (kind === 'write' || (kind === 'read' && o.explain)) {
      return (async () => {
        s.settings = await probe(self);
        if (kind === 'read') {
          const r = await orig.call(self, `EXPLAIN (ANALYZE, ${o.buffers ? 'BUFFERS, ' : ''}FORMAT JSON) ${text}`, values ?? []);
          const p = r.rows[0]['QUERY PLAN'];
          s.plan = (typeof p === 'string' ? JSON.parse(p) : p)[0].Plan;
        }
        const t0 = performance.now();
        try { return await orig.apply(self, a); } finally { s.ms = performance.now() - t0; }
      })();
    }
    const t0 = performance.now();
    const r = orig.apply(this, a);
    if (r && typeof r.then === 'function') r.then(() => { s.ms = performance.now() - t0; }, () => { s.ms = performance.now() - t0; });
    return r;
  };
  let result: T;
  try {
    result = await fn();
  } finally {
    pg.Client.prototype.query = orig;
    Error.stackTraceLimit = limit;
  }
  // Fail closed (POLY-244): a statement that names a public table but is neither a read nor a write was not planned and not checked; it
  // fails here by its site, never passes unseen.
  const unclassified = stmts.filter((x) => x.kind === 'other' && PUBLIC.test(x.text));
  if (unclassified.length > 0) throw new Error(`recordPage: ${unclassified.length} statement(s) name a public table but are neither a read nor a write, so none was planned: ${unclassified.map((x) => `${x.site} | ${x.text.replace(/\s+/g, ' ').trim().slice(0, 80)}`).join(' ; ')}`);
  return { result, stmts };
}

/** `index`: a Bitmap Index Scan, counted in index entries (dead tuples included), so held to the bound over its loops but not to the per-loop own count. */
export type ScanNode = { type: string; relation: string; read: number; perLoop: number; index?: boolean };
/**
 * Every scan node with its relation and the rows it read in one loop (returned plus removed by a filter or recheck), and over all loops.
 * A Bitmap Index Scan has no relation of its own: it counts against the Bitmap Heap Scan above it, with the index entries it matched
 * (POLY-244: a BitmapAnd whose entity-wide index matched every line of the entity once per outer row, while its heap node read 2 rows a loop).
 */
export function scansOf(plan: any, out: ScanNode[] = [], heap?: string): ScanNode[] {
  const loops = plan['Actual Loops'] ?? 1;
  if (plan['Relation Name']) {
    const perLoop = (plan['Actual Rows'] ?? 0) + (plan['Rows Removed by Filter'] ?? 0) + (plan['Rows Removed by Index Recheck'] ?? 0);
    out.push({ type: plan['Node Type'], relation: plan['Relation Name'], read: perLoop * loops, perLoop });
  } else if (plan['Node Type'] === 'Bitmap Index Scan' && heap) {
    const perLoop = plan['Actual Rows'] ?? 0;
    out.push({ type: `Bitmap Index Scan ${plan['Index Name']}`, relation: heap, read: perLoop * loops, perLoop, index: true });
  }
  const below = plan['Node Type'] === 'Bitmap Heap Scan' ? plan['Relation Name'] : /^Bitmap(?:And|Or)$/.test(plan['Node Type']) ? heap : undefined;
  for (const p of plan.Plans ?? []) scansOf(p, out, below);
  return out;
}
/** The public tables a statement names in FROM or JOIN. */
export const tablesOf = (text: string): string[] => [...new Set([...text.matchAll(/\b(?:FROM|JOIN)\s+public\.([a-z_]+)/gi)].map((m) => m[1]!.toLowerCase()))];
export const oneLine = (t: string, n = 120): string => t.replace(/\s+/g, ' ').trim().slice(0, n);

// ---------------------------------------------------------------------------- the fixture
export type Size = { label: string; own: number; ownWaiting: number; foreign: number; foreignWaiting: number };
export const SIZES: Size[] = [
  { label: 'a small share', own: 300, ownWaiting: 30, foreign: 3_000, foreignWaiting: 300 },
  { label: 'a half share (Persona 1 ten years)', own: 4_500, ownWaiting: 450, foreign: 4_500, foreignWaiting: 450 },
  { label: 'a small instance', own: 20, ownWaiting: 5, foreign: 20, foreignWaiting: 5 },
];
export const FOREIGN_ENTITIES = 3;

export type PageWorld = { me: World; other: World; foreign: string[]; target: Target; own: Record<string, number>; seconds: number };

let vocab: string[] | undefined;
export function personaWords(): string[] {
  const today = new Date().toISOString().slice(0, 10);
  vocab ??= [...new Set(['p1-chk', 'p1-card'].flatMap((ref) => generatePersonaRows(persona1, ref, { from: '2020-01-01', to: today }).map((r) => r.payee)))].filter((p) => /[\p{L}\p{N}]{2}/u.test(p)).slice(0, 400);
  return vocab;
}

/** The fixture in `db` (connected): own rows in the page's entity, as many in a seated second entity, the foreign rows split over three. */
export async function pageWorld(db: string, fx: Size): Promise<PageWorld> {
  const t0 = Date.now();
  const words = personaWords();
  expect(words.length, 'Persona 1 payees').toBeGreaterThanOrEqual(5);
  const fill = async (w: World, posted: number, waits: number, seed: number) => {
    bulkRows(db, (await postedBank(w, words[0]!)).raw.id, posted - 1, { posted: true, seed, actor: w.manager.id, words });
    bulkRows(db, waiting(w, words[1]!).id, waits - 1, { posted: false, seed: seed + 1, actor: w.manager.id, words });
  };
  const me = await fedWorld(db);
  // before the bulk rows: the bulk copies take journal numbers without moving the entity's counter
  await handEntry(me, 'qa hand entry');
  await fill(me, fx.own, fx.ownWaiting, 1);
  const postedRaw = one(db, `SELECT r.id FROM public.raw_transaction r JOIN public.draft d ON d.raw_transaction_id = r.id WHERE r.entity_id = '${me.e}' AND d.entry_id IS NOT NULL ORDER BY r.posted_date, r.id LIMIT 1`);
  // the wider policy: a viewer seat in a second entity with as many rows; the page's entity filter leaves it out, the policy does not
  const other = await fedWorld(db);
  await handEntry(other, 'qa hand entry');
  await fill(other, fx.own, fx.ownWaiting, 21);
  seat(other, me.manager, 'viewer');
  const foreign: string[] = [];
  for (let k = 0; k < FOREIGN_ENTITIES; k++) {
    const them = await fedWorld(db);
    foreign.push(them.e);
    await handEntry(them, 'qa hand entry');
    await fill(them, Math.ceil(fx.foreign / FOREIGN_ENTITIES), Math.ceil(fx.foreignWaiting / FOREIGN_ENTITIES), 3 + 2 * k);
  }
  must(ANALYZE_ALL, db);
  const own: Record<string, number> = {};
  for (const t of WATCHED) own[t] = count(db, `SELECT count(*) FROM public.${t} WHERE entity_id = '${me.e}'`);
  for (const t of WATCHED) {
    expect(count(db, `SELECT count(*) FROM public.${t} WHERE entity_id = '${other.e}'`), `the fixture: the seated entity's ${t} rows at least the page's`).toBeGreaterThanOrEqual(own[t]!);
    expect(count(db, `SELECT count(*) FROM public.${t} WHERE entity_id = ANY('{${foreign.join(',')}}'::uuid[])`), `the fixture: foreign ${t} rows at least the page's`).toBeGreaterThanOrEqual(own[t]!);
  }
  // the device holds only while the policy shows the seated entity's rows to the caller: read them under the policy alone
  const seen = await withSession(me.manager.handle, async (tx) =>
    (await clientOf(tx as never).query('SELECT (SELECT count(*) FROM public.journal_line WHERE entity_id = $1)::int AS l, (SELECT count(*) FROM public.raw_transaction WHERE entity_id = $1)::int AS r', [other.e])).rows[0] as { l: number; r: number });
  expect(seen, 'the caller reads the seated entity\'s rows under the policy').toEqual({
    l: count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${other.e}'`), r: count(db, `SELECT count(*) FROM public.raw_transaction WHERE entity_id = '${other.e}'`) });
  return { me, other, foreign, target: { entity: me.e, account: me.cash, postedRaw }, own, seconds: (Date.now() - t0) / 1000 };
}
