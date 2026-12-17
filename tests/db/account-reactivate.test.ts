// POLY-190 C9 (ruling §3 C9, Principal 2026-12-17 "refuse and say why"): making an account active is refused while the account above it is inactive,
// in the database (ledger_account_45_lifecycle, 23514) and in the route (422 parent_inactive); the chart read's canReactivate says so. The races
// are in the SERIAL account-inactive-race.test.ts. Titles end [red if: <fault>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { plant } from './helpers/account';
import { acct } from './helpers/chart';
import { one, world, type World } from './helpers/posting';
import { psql } from './helpers/pg';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';

let db: string;
let w: World;
let n = 0;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(() => disconnect());

/** A liability P under Liabilities and C under P, both hand accounts, both made inactive (child first) through the route. */
async function pair(): Promise<{ p: string; c: string }> {
  const k = String(++n).padStart(3, '0');
  const p = plant(db, w.e, { number: `2000-${k}`, parent: acct(db, w.e, 'liabilities').id, cls: 'liability' });
  const c = plant(db, w.e, { number: `2000-${k}-001`, parent: p, cls: 'liability' });
  for (const id of [c, p]) { const a = await patch(id, true); expect(a.status, a.text).toBe(200); }
  return { p, c };
}
const reactivate = (id: string) => { const r = psql(`UPDATE public.ledger_account SET inactive_at = NULL WHERE id = '${id}'`, db); expect(r.ok, r.err).toBe(true); };
const patch = (id: string, inactive: boolean) => api('PATCH', `/api/v1/entities/${w.e}/accounts/${id}`, { handle: w.manager.handle, body: { inactive } });
const active = (id: string) => one(db, `SELECT inactive_at IS NULL FROM public.ledger_account WHERE id = '${id}'`) === 't';
const chartRow = async (id: string) => {
  const r = await api('GET', `/api/v1/entities/${w.e}/chart`, { handle: w.manager.handle });
  expect(r.status, r.text).toBe(200);
  return (r.body.accounts as any[]).find((x) => x.id === id);
};

describe('C9 in the database', () => {
  it('reactivating C while P is inactive is refused 23514 "ledger account <C> is under an inactive account; it cannot be made active"; C stays inactive  [red if: the lifecycle reactivates with no condition (L4 today)]', async () => {
    const { c } = await pair();
    const r = psql(`UPDATE public.ledger_account SET inactive_at = NULL WHERE id = '${c}'`, db);
    expect([r.ok, r.sqlstate]).toEqual([false, '23514']);
    expect(r.err).toContain(`ledger account ${c} is under an inactive account; it cannot be made active`);
    expect(active(c)).toBe(false);
  });
  it('positive: P made active first, then C reactivates  [red if: the rule reads the parent\'s old value, or refuses every reactivation]', async () => {
    const { p, c } = await pair();
    reactivate(p);
    reactivate(c);
    expect([active(p), active(c)]).toEqual([true, true]);
  });
  it('a top-level hand account (its parent a group that is never inactive) reactivates  [red if: a missing or system parent counts as inactive]', async () => {
    const k = String(++n).padStart(3, '0');
    const a = plant(db, w.e, { number: `2000-${k}`, parent: acct(db, w.e, 'liabilities').id, cls: 'liability' });
    expect((await patch(a, true)).status).toBe(200);
    reactivate(a);
    expect(active(a)).toBe(true);
  });
});

describe('C9 in the route and the chart read', () => {
  it('PATCH {inactive: false} on C under an inactive P: 422 parent_inactive, C stays inactive; after P, 200  [red if: the route does not map the refusal (500), or maps it to another code]', async () => {
    const { p, c } = await pair();
    expect(refusal(await patch(c, false))).toEqual(refused(422, 'parent_inactive'));
    expect(active(c)).toBe(false);
    expect((await patch(p, false)).status).toBe(200);
    const ok = await patch(c, false);
    expect(ok.status, ok.text).toBe(200);
    expect(active(c)).toBe(true);
  });
  it('canReactivate is false on C while P is inactive, true on P, and true on C once P is active  [red if: canReactivate leaves out "the parent is active"]', async () => {
    const { p, c } = await pair();
    expect([(await chartRow(c))?.canReactivate, (await chartRow(p))?.canReactivate]).toEqual([false, true]);
    expect((await patch(p, false)).status).toBe(200);
    expect((await chartRow(c))?.canReactivate).toBe(true);
  });
});
