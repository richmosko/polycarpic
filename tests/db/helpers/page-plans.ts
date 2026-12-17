// POLY-244: what a visit sent and how each read was planned, apart from the pages themselves (page-reads.ts, page-visit.ts), so a test that
// counts plans imports no page it does not visit (tests/ci/db-filter-imports.test.ts: a db area's import closure stays inside its paths).
//
// recordPage() watches every statement any pg client sends while a visit runs (pg's Client.prototype.query), with the source line that
// sent it (the nearest packages/ or apps/ frame outside packages/db). With `explain`, each read of a public table is planned on the same
// client just before it runs: `EXPLAIN (ANALYZE, FORMAT JSON)` in the page's own transaction, so the plan sees the settings the build set
// there and the same snapshot. Each such read and each write also records the transaction's enable_seqscan and jit at that moment.
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { join, relative } from 'node:path';
import { expect } from 'vitest';
import { withSession } from '../../../packages/db/src/index.ts';
import { clientOf } from '../../../packages/db/src/auth.ts';
import { WATCHED } from './bulk-rows';
import { ROOT } from './pg';

export { WATCHED };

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

export { scansOf, type ScanNode } from './plan-scans';
/** The public tables a statement names in FROM or JOIN. */
export const tablesOf = (text: string): string[] => [...new Set([...text.matchAll(/\b(?:FROM|JOIN)\s+public\.([a-z_]+)/gi)].map((m) => m[1]!.toLowerCase()))];
export const oneLine = (t: string, n = 120): string => t.replace(/\s+/g, ' ').trim().slice(0, n);

