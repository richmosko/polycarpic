// POLY-244 (the lead's plan, item 3; seceng-238 F1): the POLY-238 planner settings (enable_seqscan and jit off, transaction-local) are on
// every ledger read of /api/v1/entities/[id] and of the eight page loads below, through one shared entry point in @poly/db,
// `withEntityRead(handle, fn)`: withSession with entityReadSettings as its first statement (process/cairn/reviews/POLY-244/test-seam.md).
// Static: every GET under apps/web/src/routes/api/v1/entities/[id]/ is listed, as a read or as exempt with its reason, so a new read route
// is red until it is listed; inside a listed GET or load no bare withSession is left. No write handler calls the entry point: a write
// transaction never runs with the settings (page-reads-plan.test.ts holds that at run time). Titles end [red if: <wrong build>].
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROUTES = 'apps/web/src/routes';
const ENTITY_API = `${ROUTES}/api/v1/entities/[id]`;

/** Every GET under ENTITY_API that reads the entity's ledger, import or rule tables: path below ENTITY_API. */
export const READ_ROUTES = [
  'accounts/[accountId]/move-preview',
  'accounts/[accountId]/register',
  'chart',
  'connections',
  'copy-preview',
  'custodial-accounts',
  'custodial-accounts/[ca]/duplicates',
  'custodial-accounts/[ca]/feed-start',
  'custodial-accounts/[ca]/held',
  'import-schedule', // POLY-204: reads entity_import_settings and the entity's connections' state for the page's note, through withEntityRead
  'journal-entries',
  'journal-entries/[entryId]',
  'provider-categories',
];
/** GETs under ENTITY_API that read no ledger table, each with its reason. */
export const EXEMPT: Record<string, string> = {
  members: 'reads membership and user names only; no ledger, import or rule table',
  invitations: 'reads invitation rows only; no ledger, import or rule table',
};
/** The page loads (path below ROUTES) whose reads run under the settings: POLY-238's four and the four seceng-238 F1 named. */
export const READ_PAGES = [
  'dashboard',
  'general-ledger',
  'general-ledger/accounts/[accountId]',
  'transactions',
  'custodial-accounts',
  'custodial-accounts/connections',
  'transactions/rules',
  'settings/export',
];

const read = (p: string) => readFileSync(join(root, p), 'utf8');
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(join(root, dir))) {
    const p = `${dir}/${n}`;
    if (statSync(join(root, p)).isDirectory()) walk(p, out);
    else if (n === '+server.ts') out.push(p);
  }
  return out;
}
/** The text of `export const <METHOD>` up to the next top-level export (or the end of the file). */
function handler(text: string, method: string): string | null {
  const at = text.search(new RegExp(`^export const ${method}\\b`, 'm'));
  if (at < 0) return null;
  const rest = text.slice(at + 1);
  const next = rest.search(/^export /m);
  return next < 0 ? text.slice(at) : text.slice(at, at + 1 + next);
}
const routeOf = (file: string) => relative(ENTITY_API, dirname(file)).split('\\').join('/');
const servers = walk(ENTITY_API);
const BARE = /\bwithSession\s*\(/;
const ENTRY = /\bwithEntityRead\s*\(/;

describe('POLY-244 item 3: one entry point for the read settings', () => {
  it('@poly/db exports withEntityRead, and it sets the settings as its first statement  [red if: no shared entry point, or it runs a read before the settings]', () => {
    const index = read('packages/db/src/index.ts');
    expect(index, 'packages/db/src/index.ts exports withEntityRead').toMatch(/\bwithEntityRead\b/);
    const src = read('packages/db/src/read-settings.ts');
    const at = src.search(/export (?:async )?(?:function|const) withEntityRead\b/);
    expect(at, 'withEntityRead is defined beside entityReadSettings (packages/db/src/read-settings.ts)').toBeGreaterThanOrEqual(0);
    const body = src.slice(at, at + 600);
    const settings = body.search(/\bentityReadSettings\s*\(/);
    expect(settings, 'withEntityRead calls entityReadSettings').toBeGreaterThan(0);
    expect(body.slice(0, settings), 'nothing runs in the transaction before the settings').not.toMatch(/\bfn\s*\(|\.execute\s*\(/);
  });

  it('every GET under /api/v1/entities/[id] is listed, as a read or exempt with its reason  [red if: a new GET route is added and not listed]', () => {
    const gets = servers.filter((f) => handler(read(f), 'GET') !== null).map(routeOf).sort();
    expect(gets, 'the GET routes found').toEqual([...READ_ROUTES, ...Object.keys(EXEMPT)].sort());
    for (const [r, why] of Object.entries(EXEMPT)) expect(why.length, r).toBeGreaterThan(20);
  });

  it('each listed read route\'s GET runs its reads through withEntityRead, with no bare withSession  [red if: a read route opens its transaction without the settings]', () => {
    const misses: string[] = [];
    for (const r of READ_ROUTES) {
      const g = handler(read(`${ENTITY_API}/${r}/+server.ts`), 'GET')!;
      if (BARE.test(g)) misses.push(`${r}: GET calls withSession`);
      if (!ENTRY.test(g)) misses.push(`${r}: GET does not call withEntityRead`);
    }
    expect(misses).toEqual([]);
  });

  it('each listed page load runs its reads through withEntityRead, with no bare withSession  [red if: a page load opens a transaction without the settings]', () => {
    const misses: string[] = [];
    for (const p of READ_PAGES) {
      const text = read(`${ROUTES}/${p}/+page.server.ts`);
      expect(text, `${p} has no form actions (a write here would need its own rule)`).not.toMatch(/export const actions\b/);
      if (BARE.test(text)) misses.push(`${p}: load calls withSession`);
      if (!ENTRY.test(text)) misses.push(`${p}: load does not call withEntityRead`);
      if (/\bentityReadSettings\s*\(/.test(text)) misses.push(`${p}: load calls entityReadSettings itself (the entry point does)`);
    }
    expect(misses).toEqual([]);
  });

  it('no write handler under /api/v1/entities/[id] calls withEntityRead  [red if: the settings reach a write transaction]', () => {
    const misses: string[] = [];
    for (const f of servers) for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const h = handler(read(f), m);
      if (h && ENTRY.test(h)) misses.push(`${routeOf(f)} ${m}`);
    }
    expect(misses).toEqual([]);
  });
});
