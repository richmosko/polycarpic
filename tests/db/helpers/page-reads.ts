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
import { expect } from 'vitest';
import { withSession } from '../../../packages/db/src/index.ts';
import { clientOf } from '../../../packages/db/src/auth.ts';
import { generatePersonaRows, persona1 } from '../../../packages/import/src/personas/index.ts';
import { ANALYZE_ALL, bulkRows } from './bulk-rows';
import { fedWorld } from './feeds';
import { must } from './sql';
import { count, one, type User, type World } from './posting';
import { handEntry, postedBank, seat, waiting } from './search';
import { WATCHED } from './page-plans';
import { visitDashboard, visitLoad, type Target } from './page-visit';

// ---------------------------------------------------------------------------- the pages
export type Page = 'dashboard' | 'general-ledger' | 'register' | 'transactions' | 'transactions-posted';
export const PAGES: Page[] = ['dashboard', 'general-ledger', 'register', 'transactions', 'transactions-posted'];

/** One visit: the root layout load, then the page's load with every streamed promise settled. Returns the page data as sent. */
export async function visitPage(u: User, page: Page, t: Target): Promise<unknown> {
  if (page === 'dashboard') return visitDashboard(u, t);
  const mod: any =
    page === 'general-ledger' ? await import('../../../apps/web/src/routes/general-ledger/+page.server.ts')
    : page === 'register' ? await import('../../../apps/web/src/routes/general-ledger/accounts/[accountId]/+page.server.ts')
    : await import('../../../apps/web/src/routes/transactions/+page.server.ts');
  const path = page === 'general-ledger' ? '/general-ledger' : page === 'register' ? `/general-ledger/accounts/${t.account}` : '/transactions';
  return visitLoad(u, mod, path, t, { query: page === 'transactions-posted' ? `&posted=${t.postedRaw}` : '', params: page === 'register' ? { accountId: t.account } : {} });
}

// ---------------------------------------------------------------------------- what was sent: page-plans.ts
export { oneLine, recordPage, scansOf, tablesOf, WATCHED, type ScanNode, type Settings, type Stmt } from './page-plans';
export { type Target } from './page-visit';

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
