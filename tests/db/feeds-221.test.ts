// POLY-221 C1 (process/cairn/reviews/POLY-221/c1-design.md, option B; the lead's decision in POLY-221.md) and C6. C1: PATCH provider-accounts/:pa with
// { create, feedStart? } adds the custodial account and maps it in one transaction, matched on the provider account under an advisory lock, so a lost
// answer and a second Save, or two members at once, leave one account. C6: linkedInfo's "fed by" names a linked connection's provider account when the
// open range's account has one. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { asUser, providerAccountOf, world, type World } from './helpers/posting';
import { mapRoute, nextManager, plantRange, unfed } from './helpers/feeds';
import { must } from './helpers/sql';
import { linkedInfo } from '../../packages/ledger/src/custodial.ts';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const one = (q: string): string => must(q, db).rows[0]![0]!;
const n = (q: string): number => Number(one(q));
let seq = 0;
/** An unmapped provider account on the world's linked connection. */
const freshPa = (): string => providerAccountOf(db, w.e, w.connection, null, `c1-${++seq}-${w.e.slice(0, 8)}`);
const body = (name: string, o: { mask?: string; feedStart?: string } = {}) => ({
  create: { name, institution: 'Bank C1', accountType: 'savings', ...(o.mask === undefined ? {} : { numberLast4: o.mask }) },
  feedStart: o.feedStart ?? '2026-01-05',
});
const accounts = (name: string) => n(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}' AND name = '${name}'`);
const mappedTo = (pa: string) => one(`SELECT coalesce(custodial_account_id::text, '') FROM public.provider_account WHERE id = '${pa}'`);

describe('C1 create and map in one command', () => {
  it('a replayed create-and-map (the first answer lost) is 200 twice with the same account, and the entity holds one  [red if: a second Save creates a second account]', async () => {
    const pa = freshPa();
    const name = `Replay ${seq}`;
    const a = await mapRoute(w, nextManager(w).handle, pa, body(name, { mask: '12ab' }));
    expect(a.status, a.text).toBe(200);
    const b = await mapRoute(w, nextManager(w).handle, pa, body(name, { mask: '12ab' }));
    expect(b.status, b.text).toBe(200);
    expect(b.body.custodialAccountId, 'the replay answers the mapping that stands').toBe(a.body.custodialAccountId);
    expect(accounts(name), 'one custodial account').toBe(1);
    expect(mappedTo(pa)).toBe(a.body.custodialAccountId);
    expect(one(`SELECT coalesce(number_mask, '') FROM public.custodial_account WHERE id = '${a.body.custodialAccountId}'`), 'the mask is stored upper-cased, so a replay in either case matches').toBe('12AB');
    const c = await mapRoute(w, nextManager(w).handle, pa, body(name, { mask: '12AB' }));
    expect([c.status, c.body.custodialAccountId], c.text).toEqual([200, a.body.custodialAccountId]);
    expect(accounts(name)).toBe(1);
  });

  it('two create-and-maps at once on one provider account, by two managers: both 200 with the same account, one in the entity  [red if: the advisory lock is dropped, so both create]', async () => {
    for (let round = 0; round < 3; round++) {
      const pa = freshPa();
      const name = `Race ${seq}`;
      const [a, b] = await Promise.all([mapRoute(w, nextManager(w).handle, pa, body(name)), mapRoute(w, nextManager(w).handle, pa, body(name))]);
      expect([a.status, b.status], `${a.text} | ${b.text}`).toEqual([200, 200]);
      expect(b.body.custodialAccountId, `round ${round}: one answer`).toBe(a.body.custodialAccountId);
      expect(accounts(name), `round ${round}: one custodial account`).toBe(1);
    }
  });

  it('positive: a provider account mapped to an account with other fields gets a new one (the match is on all four fields, not the provider account alone)  [red if: any mapping is answered as it stands]', async () => {
    const pa = freshPa();
    const other = await unfed(w);
    must(`UPDATE public.provider_account SET custodial_account_id = '${other.custodial}' WHERE id = '${pa}'`, db); // mapped with no range, so a remap is allowed
    const name = `Other ${seq}`;
    const r = await mapRoute(w, nextManager(w).handle, pa, body(name));
    expect(r.status, r.text).toBe(200);
    expect(r.body.custodialAccountId).not.toBe(other.custodial);
    expect(accounts(name)).toBe(1);
    expect(mappedTo(pa)).toBe(r.body.custodialAccountId);
  });

  it('a map the definer refuses after the create rolls the create back: a feed start after today, and a provider account on an unlinking connection, leave no account  [red if: the create commits without its map]', async () => {
    const total = () => n(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`);
    const before = total();
    const future = one(`SELECT (current_date + 3)::text`);
    const pa = freshPa();
    const r = await mapRoute(w, nextManager(w).handle, pa, body(`Future ${seq}`, { feedStart: future }));
    const k = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, state) VALUES ('${w.e}', 'fake', 'aggregator', '${w.owner.id}', 'unlinking') RETURNING id`);
    const off = providerAccountOf(db, w.e, k, null, `c1-off-${++seq}-${w.e.slice(0, 8)}`);
    const u = await mapRoute(w, nextManager(w).handle, off, body(`Unlinking ${seq}`));
    for (const x of [r, u]) {
      expect(x.status, x.text).toBeGreaterThanOrEqual(400);
      expect(x.status, x.text).toBeLessThan(500);
    }
    expect(total(), 'no account was left behind').toBe(before);
    expect([mappedTo(pa), mappedTo(off)]).toEqual(['', '']);
  });

  it('a viewer and an outsider are refused and nothing is created; a body with both forms is 400  [red if: the create runs before the standing check]', async () => {
    const pa = freshPa();
    const before = n(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`);
    for (const u of [w.viewer, w.outsider]) {
      const r = await mapRoute(w, u.handle, pa, body(`Refused ${seq}`));
      expect(r.status, r.text).toBe(404);
    }
    const both = await mapRoute(w, nextManager(w).handle, pa, { ...body(`Both ${seq}`), custodialAccountId: w.custodial });
    expect(both.status, both.text).toBe(400);
    expect(n(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${w.e}'`)).toBe(before);
    expect(mappedTo(pa)).toBe('');
  });
});

describe('C6 "fed by" prefers a linked connection', () => {
  const read = async (custodial: string) => {
    const all = await asUser(w.manager, (_q, tx) => linkedInfo(tx, w.e, true));
    return all.find((c) => c.custodialId === custodial)!;
  };
  /** A second connection, unlinked, with a provider account on it. */
  const unlinkedPa = (tag: string) => {
    const k = one(`INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, state, unlinked_at) VALUES ('${w.e}', 'fake', 'aggregator', '${w.owner.id}', 'unlinked', now()) RETURNING id`);
    return { connection: k, providerAccount: providerAccountOf(db, w.e, k, null, `c6-${tag}-${w.e.slice(0, 8)}`) };
  };

  it('an open range opened on an unlinked connection names the linked connection\'s account mapped to it  [red if: fed by reads the range\'s own provider account only]', async () => {
    const f = await unfed(w);
    const old = unlinkedPa('old');
    must(`UPDATE public.provider_account SET custodial_account_id = '${f.custodial}', name = 'Old feed' WHERE id = '${old.providerAccount}'`, db);
    must(`UPDATE public.provider_account SET custodial_account_id = '${f.custodial}', name = 'Linked feed' WHERE id = '${f.pa}'`, db);
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-01-01', provider: old });
    const info = await read(f.custodial);
    expect(info.ranges.map((r) => [r.end, r.provider?.name, r.provider?.unlinkedAt === null])).toEqual([[null, 'Linked feed', true]]);
  });

  it('positive: an ended range names its own account, linked or not; an open range with no linked account names its own  [red if: every range takes a linked account]', async () => {
    const f = await unfed(w);
    const old = unlinkedPa('ended');
    must(`UPDATE public.provider_account SET custodial_account_id = '${f.custodial}', name = 'Linked now' WHERE id = '${f.pa}'`, db);
    must(`UPDATE public.provider_account SET name = 'Ran then' WHERE id = '${old.providerAccount}'`, db);
    const a = plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-01-01', provider: old });
    plantRange(db, w, { custodial: f.custodial, kind: 'ended', start: '2026-01-01', end: '2026-02-01', supersedes: a, feedId: a, provider: old });
    expect((await read(f.custodial)).ranges.map((r) => [r.end, r.provider?.name])).toEqual([['2026-02-01', 'Ran then']]);

    const g = await unfed(w);
    const lone = unlinkedPa('lone');
    must(`UPDATE public.provider_account SET custodial_account_id = '${g.custodial}', name = 'Lone old' WHERE id = '${lone.providerAccount}'`, db);
    plantRange(db, w, { custodial: g.custodial, kind: 'started', start: '2026-01-01', provider: lone });
    const info = await read(g.custodial);
    expect(info.ranges.map((r) => [r.end, r.provider?.name, typeof r.provider?.unlinkedAt])).toEqual([[null, 'Lone old', 'string']]);
  });
});
