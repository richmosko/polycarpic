// POLY-221 C1 (process/cairn/reviews/POLY-221/c1-design.md, option B; the lead's decision in POLY-221.md) and C6. C1: PATCH provider-accounts/:pa with
// { create, feedStart? } adds the custodial account and maps it in one transaction, matched on the provider account under an advisory lock, so a lost
// answer and a second Save, or two members at once, leave one account. C6: linkedInfo's "fed by" names a linked connection's provider account when the
// open range's account has one. Titles end [red if: <wrong build>].
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect, signedIn } from './helpers/web-api';
import { sessionWithHandle } from './helpers/handle';
import { lockOnly } from './helpers/locked';
import { ROOT } from './helpers/pg';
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
const pg: any = createRequire(join(ROOT, 'packages/db/package.json'))('pg');
const ADVISORY = /\bpg_advisory_xact_lock\b/i;
const textOf = (q: any[]): string => (typeof q[0] === 'string' ? q[0] : typeof q[0]?.text === 'string' ? q[0].text : '');
const mappedEvents = (pa: string) => n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}' AND kind = 'provider_account.mapped' AND payload->>'provider_account_id' = '${pa}'`);
const total = (e = w.e) => n(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${e}'`);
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

  // seceng SC1 (security-review.md): the race is held by the test, not by sleeping and not by pg_locks (tests/ci C5). Every statement passes through a hook
  // on pg's Client.query. The first call (W) to read the match has its COMMIT held back; it is let go when the second call (L) sends its
  // own advisory lock (L then waits on W's lock until W commits) or, with no lock in the build, L's custodial INSERT (so W commits under L's open work).
  it('SC1: two create-and-maps at once, each with a fresh step-up: both 200 with the same account, one account, one provider_account.mapped event  [red if: the advisory lock is dropped (two accounts), or the route runs repeatable read (the second is 500)]', async () => {
    const pa = freshPa();
    const name = `Race ${seq}`;
    const orig = pg.Client.prototype.query;
    let wClient: unknown = null;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let wAtCommit!: () => void;
    const atCommit = new Promise<void>((r) => { wAtCommit = r; });
    let heldOn: string | null = null;
    const safety = setTimeout(() => { heldOn ??= 'timeout'; release(); wAtCommit(); }, 10_000);
    pg.Client.prototype.query = function (this: unknown, ...q: any[]) {
      const text = textOf(q);
      if (wClient === null && /\bAS equal\b/.test(text)) wClient = this; // W: the first call to read the match (with or without a lock before it)
      else if (this === wClient && /^\s*COMMIT\b/i.test(text)) { wAtCommit(); return gate.then(() => orig.apply(this, q)); }
      else if (wClient !== null && this !== wClient && heldOn === null && ((ADVISORY.test(text) && text.includes('provider_account_map')) || /insert\s+into\s+("?public"?\.)?"?custodial_account"?[\s(]/i.test(text))) {
        heldOn = ADVISORY.test(text) ? 'lock' : 'insert';
        const r = orig.apply(this, q);
        release();
        return r;
      }
      return orig.apply(this, q);
    };
    try {
      const W = mapRoute(w, nextManager(w).handle, pa, body(name));
      await atCommit;
      const L = mapRoute(w, nextManager(w).handle, pa, body(name));
      const [a, b] = await Promise.all([W, L]);
      expect([a.status, b.status], `${a.text} | ${b.text}`).toEqual([200, 200]);
      expect(b.body.custodialAccountId, 'one answer').toBe(a.body.custodialAccountId);
      expect(accounts(name), 'one custodial account').toBe(1);
      expect(mappedEvents(pa), 'one provider_account.mapped event').toBe(1);
      expect(heldOn, 'the race was held at the second call\'s lock').toBe('lock');
    } finally {
      clearTimeout(safety);
      pg.Client.prototype.query = orig;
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

  it('SC2: an exact replay with a lower-case mask (ab12) answers the same account, no second account, no second mapped event  [red if: the match never holds, or the mask is not upper-cased before it]', async () => {
    const pa = freshPa();
    const name = `Lower ${seq}`;
    const a = await mapRoute(w, nextManager(w).handle, pa, body(name, { mask: 'ab12' }));
    expect(a.status, a.text).toBe(200);
    const before = total();
    const b = await mapRoute(w, nextManager(w).handle, pa, body(name, { mask: 'ab12' }));
    expect([b.status, b.body.custodialAccountId], b.text).toEqual([200, a.body.custodialAccountId]);
    expect(total(), 'no account added').toBe(before);
    expect(mappedEvents(pa), 'one mapped event').toBe(1);
  });

  // The lead's isolating rule (POLY-196): the route and the ledger both upper-case the mask, so a route case cannot see the ledger's own. This one
  // calls the ledger below the route with a lower-case mask, so feeds.ts's .toUpperCase() alone is what it proves.
  it('SC2, below the route: createAndMapProviderAccount called twice with a lower-case mask (cd34) answers one account, stored upper-case  [red if: the ledger matches the mask as sent]', async () => {
    const { createAndMapProviderAccount } = await import('../../packages/ledger/src/index.ts');
    const pa = freshPa();
    const name = `Ledger ${seq}`;
    const create = { name, institution: 'Bank C1', accountType: 'savings' as const, numberLast4: 'cd34' };
    const call = () => asUser(nextManager(w), (_q, tx) => createAndMapProviderAccount(tx, w.e, pa, { create, feedStart: '2026-01-05' }));
    const a = await call();
    const b = await call();
    expect([a.created, b.created], 'the second call creates nothing').toEqual([true, false]);
    expect(b.account.custodialAccountId).toBe(a.account.custodialAccountId);
    expect(accounts(name), 'one custodial account').toBe(1);
    expect(one(`SELECT coalesce(number_mask, '') FROM public.custodial_account WHERE id = '${a.account.custodialAccountId}'`)).toBe('CD34');
  });

  it('SC3: a viewer and a locked-seat manager each send an EQUAL replay of a manager\'s mapping: 404 not_found, nothing added, the provider account unchanged  [red if: the standing check is dropped (the equal replay answers 200)]', async () => {
    const pa = freshPa();
    const name = `Seat ${seq}`;
    const a = await mapRoute(w, nextManager(w).handle, pa, body(name));
    expect(a.status, a.text).toBe(200);
    const locked = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${locked.id}', 'manager')`, db);
    lockOnly(db, locked.id);
    const before = total();
    for (const [who, u] of [['viewer', w.viewer], ['locked seat', locked]] as const) {
      const r = await mapRoute(w, u.handle, pa, body(name));
      expect([r.status, r.body?.code], `${who}: ${r.text}`).toEqual([404, 'not_found']);
    }
    expect(total()).toBe(before);
    expect(mappedTo(pa)).toBe(a.body.custodialAccountId);
    expect(mappedEvents(pa)).toBe(1);
  });

  it('SC4: no fresh step-up, with a sibling of the same institution and type present: 403 step_up_required, no account, no ledger account, the sibling not renamed, no audit event, the provider account unmapped  [red if: the create commits outside the map\'s transaction]', async () => {
    const pa = freshPa();
    const sib = await mapRoute(w, nextManager(w).handle, freshPa(), body(`Sibling ${seq}`, { mask: '5151' }));
    expect(sib.status, sib.text).toBe(200);
    const ledgerNames = () => must(`SELECT string_agg(name, '|' ORDER BY id) FROM public.ledger_account WHERE entity_id = '${w.e}'`, db).rows[0]![0];
    const stale = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${stale.id}', 'manager')`, db);
    const handle = sessionWithHandle(db, stale.id).handle; // a session with no step-up stamp
    const [accts, ledgers, names, audits] = [total(), n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`), ledgerNames(), n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`)];
    const r = await mapRoute(w, handle, pa, body(`Stale ${seq}`, { mask: '6262' }));
    expect([r.status, r.body?.code], r.text).toEqual([403, 'step_up_required']);
    expect(total(), 'no custodial account').toBe(accts);
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${w.e}'`), 'no ledger account').toBe(ledgers);
    expect(ledgerNames(), 'the sibling is not renamed').toBe(names);
    expect(n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`), 'no audit event').toBe(audits);
    expect(mappedTo(pa)).toBe('');
  });

  it('SC5: a manager of A and B sends B\'s provider account under A with a body equal to B\'s mapping: 404, nothing created in A or B  [red if: the match is not bound to the entity in the path]', async () => {
    const b = await world(db);
    const both = nextManager(w);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${b.e}', '${both.id}', 'manager')`, db);
    const bPa = providerAccountOf(db, b.e, b.connection, null, `c1-b-${++seq}-${b.e.slice(0, 8)}`);
    const name = `Cross ${seq}`;
    const made = await mapRoute(b, both.handle, bPa, body(name));
    expect(made.status, made.text).toBe(200);
    const [inA, inB] = [total(w.e), total(b.e)];
    const r = await mapRoute(w, both.handle, bPa, body(name));
    expect([r.status, r.body?.code], r.text).toEqual([404, 'not_found']);
    expect([total(w.e), total(b.e)]).toEqual([inA, inB]);
  });

  it('SC5, a non-member of B: a manager of A alone sends B\'s provider account under A with a body equal to B\'s mapping: 404, nothing created; RLS hides B\'s row even with the entity bind gone  [red if: the match reads past RLS]', async () => {
    const b = await world(db);
    const bManager = nextManager(b);
    const bPa = providerAccountOf(db, b.e, b.connection, null, `c1-nb-${++seq}-${b.e.slice(0, 8)}`);
    const name = `Outside ${seq}`;
    const made = await mapRoute(b, bManager.handle, bPa, body(name));
    expect(made.status, made.text).toBe(200);
    const aOnly = nextManager(w);
    expect(n(`SELECT count(*) FROM public.membership WHERE entity_id = '${b.e}' AND user_id = '${aOnly.id}'`), 'the fixture: no seat in B').toBe(0);
    const [inA, inB] = [total(w.e), total(b.e)];
    const r = await mapRoute(w, aOnly.handle, bPa, body(name));
    expect([r.status, r.body?.code], r.text).toEqual([404, 'not_found']);
    expect([total(w.e), total(b.e)]).toEqual([inA, inB]);
  });

  it('SC6: an equal replay with another feed start is 409 already_linked with the account and its stored start; one account, the range unchanged, no audit event  [red if: the kept account is mapped again (200)]', async () => {
    const pa = freshPa();
    const name = `Start ${seq}`;
    const a = await mapRoute(w, nextManager(w).handle, pa, body(name, { feedStart: '2026-01-05' }));
    expect(a.status, a.text).toBe(200);
    const id = a.body.custodialAccountId as string;
    const ranges = () => must(`SELECT string_agg(id::text || ':' || starts_on::text || ':' || coalesce(ends_on::text, ''), '|' ORDER BY id) FROM public.custodial_feed_range WHERE custodial_account_id = '${id}'`, db).rows[0]![0];
    const [before, r0, audits] = [total(), ranges(), n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`)];
    const r = await mapRoute(w, nextManager(w).handle, pa, body(name, { feedStart: '2026-01-20' }));
    expect({ status: r.status, body: r.body }, r.text).toEqual({ status: 409, body: { code: 'already_linked', custodialAccountId: id, feedStart: '2026-01-05' } });
    expect(total()).toBe(before);
    expect(ranges(), 'the range is unchanged').toBe(r0);
    expect(n(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${w.e}'`), 'no audit event').toBe(audits);
    const same = await mapRoute(w, nextManager(w).handle, pa, body(name, { feedStart: '2026-01-05' }));
    expect([same.status, same.body.custodialAccountId], 'positive: the same start answers as it stands').toEqual([200, id]);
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
