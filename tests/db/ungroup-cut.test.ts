// POLY-222 trap 15 as Addendum 1 (A1.2, A1.3) rewrites it, and seceng SC12: an entry cut by the Posted limit, or reached by focus, is read whole.
// POSTED_LIMIT is lowered to 4 for this file only (the ruling's 98 seeded entries scaled down: the cut still falls inside a 3-row entry).
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../packages/posting/src/checks.ts', async (orig) => ({ ...(await orig<Record<string, unknown>>()), POSTED_LIMIT: 4 }));
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { must } from './helpers/pg';
import { type Raw, type User, type World } from './helpers/posting';
import { grouped } from './helpers/import-ungroup';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(async () => { await disconnect(); });

async function load(x: World, user: User, query = ''): Promise<any> {
  const { load: fn } = (await import('../../apps/web/src/routes/transactions/+page.server.ts')) as any;
  const data = await fn({
    locals: { handle: user.handle },
    parent: async () => ({ current: x.e, switcher: [{ id: x.e, name: 'E', type: 'trust', role: 'manager' }] }),
    url: new URL(`https://app.qa.test/transactions${query}`),
    cookies: { get: () => undefined }, params: {}, depends: () => {}, setHeaders: () => {},
  });
  return data.review === null ? null : await data.review;
}
const rowsOfEntry = (review: any, entry: string) => review.posted.filter((r: any) => r.kind === 'imported' && r.entryId === entry);
/** Two newer single-row entries, a 3-row entry the limit (4) cuts inside, and an older 2-row entry past the cut. */
async function seed(x: World) {
  const a = await grouped(x, [{ amount: '-1.00', date: '2026-01-20', payee: 'Newest A' }]);
  const b = await grouped(x, [{ amount: '-2.00', date: '2026-01-19', payee: 'Newest B' }]);
  const cut = await grouped(x, [{ amount: '-3.00', date: '2026-01-15', payee: 'Cut A' }, { amount: '-4.00', date: '2026-01-15', payee: 'Cut B' }, { amount: '-5.00', date: '2026-01-15', payee: 'Cut C' }]);
  const old = await grouped(x, [{ amount: '-6.00', date: '2026-01-05', payee: 'Old A' }, { amount: '-7.00', date: '2026-01-05', payee: 'Old B' }]);
  return { a, b, cut, old };
}
/** Each row's bankLine names the bank line whose memo is its payee: a bijection over 0..n-1. */
const expectLines = (rows: any[], E: { rows: Raw[] }) => {
  expect(rows.map((r: any) => r.bankLine).sort()).toEqual(E.rows.map((_, i) => i));
  for (const r of rows) {
    expect(r.ungroupable, r.payee).toBe('yes');
    expect(r.bankLines[r.bankLine].memo, `${r.payee}'s bank line`).toBe(r.payee);
  }
};

describe('a cut group is read whole (A1.2, A1.3; trap 15)', () => {
  it('the 3-row entry the limit cuts inside lists all 3 rows, each "yes" with its own bankLine  [red if: the short-entry read missing, or the read pairs a partial set]', async () => {
    const x = await world(db);
    const { cut, old } = await seed(x);
    const review = await load(x, x.manager);
    const rows = rowsOfEntry(review, cut.entry);
    expect(rows).toHaveLength(3);
    expectLines(rows, cut);
    expect(rowsOfEntry(review, old.entry), 'the entry wholly past the cut stays out').toEqual([]);
  });
  it('a focused row of a 2-row entry past the cut lists both rows, each with its bankLine  [red if: cutAtLimit drops the focused row\'s sibling]', async () => {
    const x = await world(db);
    const { cut, old } = await seed(x);
    const review = await load(x, x.manager, `?posted=${old.rows[1]!.id}`);
    const rows = rowsOfEntry(review, old.entry);
    expect(rows).toHaveLength(2);
    expectLines(rows, old);
    expect(rowsOfEntry(review, cut.entry)).toHaveLength(3);
  });
});

describe('SC12: the extra read stays in this entity', () => {
  it('a focused id of another entity\'s raw row (the user a manager of both) adds no row, no bankLine and no extra-read row (SC12 @ 5c7c3067)  [red if: the entity term dropped from the focus read (list.ts:240), or from it and the summary read (reads.ts:99)]', async () => {
    const x = await world(db);
    const y = await world(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${y.e}', '${x.manager.id}', 'manager')`, db);
    await seed(x);
    const foreign = await grouped(y, [{ amount: '-8.00', date: '2026-01-05', payee: 'Foreign A' }, { amount: '-9.00', date: '2026-01-05', payee: 'Foreign B' }]);
    // The control is a focus on an id no entity holds (seceng §9 @ eddba962): B's id must read exactly as an unknown one, and the load must resolve.
    const unknown = await load(x, x.manager, `?posted=00000000-0000-4000-8000-000000000222`);
    const ids = (r: any) => r.posted.map((p: any) => `${p.kind}:${p.rawTransactionId ?? p.entryId}:${p.bankLine ?? ''}`).sort();
    const focusedLoad = load(x, x.manager, `?posted=${foreign.rows[0]!.id}`);
    await expect(focusedLoad, 'the load with B\'s focused id resolves').resolves.toBeTruthy();
    const focused = await focusedLoad;
    expect(focused.posted.filter((r: any) => r.entryId === foreign.entry || foreign.rows.some((f) => f.id === r.rawTransactionId)), 'no B row').toEqual([]);
    expect(ids(focused), 'the rows of an unknown-focus load').toEqual(ids(unknown));
    const text = JSON.stringify(focused);
    for (const s of [foreign.entry, ...foreign.rows.map((r) => r.id), 'Foreign A', 'Foreign B']) expect(text, s).not.toContain(s);
  });
});
