// POLY-220f thin slice (qa): the table, its guard and the one reader, ruling §1 F0/F1, §3.1, §3.3, §3.4; seceng SC1, SC2 (T2, T3's reader half).
// Red before 0055 because public.custodial_feed_range does not exist. Each refusal asserts the SQLSTATE and the exact text (helpers/feeds.ts T220).
// Ranges are planted through plantRange (SET LOCAL ROLE poly_journal): the guard admits no other writer, so a superuser insert is the control.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { custodialOf, one, world, type World } from './helpers/posting';
import { must } from './helpers/sql';
import { coveredBy, currentOf, plantError, plantRange, refused, spansOf, T220, versionsOf, writeSeq } from './helpers/feeds';

let db: string;
let w: World;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
});
afterAll(() => disconnect());

let n = 0;
const fresh = async (): Promise<string> => (await custodialOf(db, w.e, w.owner.handle, 'checking', `Feed ${++n}`)).custodial;
const expectRefusal = (got: { code: string; message: string }, want: readonly string[]) => {
  expect(got.code).toBe(want[0]);
  expect(got.message).toContain(want[1]);
};

describe('F1: one reader, half-open [start, end)', () => {
  it('start is covered, the day before is not; the day before the end is covered, the end is not (ended range)', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-02-10' });
    plantRange(db, w, { custodial: c, kind: 'ended', start: '2026-02-10', end: '2026-02-20', supersedes: first, feedId: first });
    expect(spansOf(db, c)).toEqual([['2026-02-10', '2026-02-20']]);
    expect(coveredBy(db, w.e, c, '2026-02-09'), 'the day before the start').toBeNull();
    expect(coveredBy(db, w.e, c, '2026-02-10'), 'the start').toBe('2026-02-10');
    expect(coveredBy(db, w.e, c, '2026-02-19'), 'the day before the end').toBe('2026-02-10');
    expect(coveredBy(db, w.e, c, '2026-02-20'), 'the end').toBeNull();
  });
  it('an open range covers every day from its start; the superseded version is not current, only its successor is', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-03-10' });
    plantRange(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first, reason: 'qa move' });
    expect(versionsOf(db, c).map((r) => r.kind)).toEqual(['started', 'moved']);
    expect(currentOf(db, c).map((r) => r.startsOn)).toEqual(['2026-03-01']);
    expect(coveredBy(db, w.e, c, '2026-02-28')).toBeNull();
    expect(coveredBy(db, w.e, c, '2026-03-05'), 'inside the moved range, before the old start').toBe('2026-03-01');
    expect(coveredBy(db, w.e, c, '2099-01-01')).toBe('2026-03-01');
  });
  it('an empty range (end = start) is admitted and covers no day', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-04-01' });
    plantRange(db, w, { custodial: c, kind: 'ended', start: '2026-04-01', end: '2026-04-01', supersedes: first, feedId: first });
    expect(coveredBy(db, w.e, c, '2026-04-01')).toBeNull();
  });
  it("another custodial account's range covers nothing here", async () => {
    const a = await fresh();
    const b = await fresh();
    plantRange(db, w, { custodial: a, start: '2026-05-01' });
    expect(coveredBy(db, w.e, b, '2026-05-02')).toBeNull();
  });
});

describe('the guard (SC2, T2): who writes, and what a version may be', () => {
  it('a superuser INSERT outside poly_journal is refused 42501 (positive control: the same row as poly_journal commits)', async () => {
    const c = await fresh();
    const row = `INSERT INTO public.custodial_feed_range (entity_id, custodial_account_id, feed_id, kind, starts_on, actor_user_id)
      VALUES ('${w.e}', '${c}', gen_random_uuid(), 'started', DATE '2026-06-01', '${w.owner.id}')`;
    expectRefusal(refused(db, row), T220.GUARD_WRITER);
    expectRefusal(refused(db, `SET LOCAL ROLE poly_owner; ${row}`), T220.GUARD_WRITER);
    expect(spansOf(db, c)).toEqual([]);
    must(`SET LOCAL ROLE poly_journal; ${row}`, db);
    expect(spansOf(db, c)).toEqual([['2026-06-01', null]]);
  });
  it('a UPDATE of a version is refused 42501 append-only, even as superuser', async () => {
    const c = await fresh();
    plantRange(db, w, { custodial: c, start: '2026-06-01' });
    expectRefusal(refused(db, `UPDATE public.custodial_feed_range SET starts_on = DATE '2026-05-01' WHERE custodial_account_id = '${c}'`), T220.GUARD_UPDATE);
    expect(spansOf(db, c)).toEqual([['2026-06-01', null]]);
  });
  it('overlap: a second current range that overlaps the first is 23514 overlap; a disjoint one is admitted', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-01-01' });
    plantRange(db, w, { custodial: c, kind: 'ended', start: '2026-01-01', end: '2026-01-31', supersedes: first, feedId: first });
    expectRefusal(plantError(db, w, { custodial: c, kind: 'started', start: '2026-01-15', end: '2026-02-15' })!, T220.OVERLAP(c));
    expect(plantError(db, w, { custodial: c, kind: 'started', start: '2026-01-31', end: '2026-02-15' }), 'starting on the end day does not overlap').toBeNull();
    expect(spansOf(db, c)).toEqual([['2026-01-01', '2026-01-31'], ['2026-01-31', '2026-02-15']]);
  });
  it('two open ranges are 23514 overlap', async () => {
    const c = await fresh();
    plantRange(db, w, { custodial: c, start: '2026-01-01' });
    expectRefusal(plantError(db, w, { custodial: c, start: '2026-09-01' })!, T220.OVERLAP(c));
  });
  it('the version rules (B4): each refused 23514 "feed version is not valid"', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-01-01' });
    const bad = [
      { kind: 'started', supersedes: first, feedId: first }, // started must not supersede
      { kind: 'moved', start: '2026-01-02', reason: 'qa' }, // moved must supersede
      { kind: 'moved', start: '2026-01-02', supersedes: first, feedId: first, end: '2026-02-01', reason: 'qa' }, // a move keeps ends_on NULL
      { kind: 'ended', start: '2026-01-02', supersedes: first, feedId: first, end: '2026-02-01' }, // an end keeps the start
    ] as const;
    for (const b of bad) expectRefusal(plantError(db, w, { custodial: c, start: '2026-01-01', ...b } as any)!, T220.VERSION(c));
    expect(versionsOf(db, c).map((r) => r.kind), 'nothing past the first version was written').toEqual(['started']);
    expect(one(db, `SELECT count(*) FROM public.custodial_feed_range WHERE custodial_account_id = '${c}'`)).toBe('1');
  });
  it('an insert bumps the entity write sequence (T14)', async () => {
    const c = await fresh();
    const before = writeSeq(db, w.e);
    plantRange(db, w, { custodial: c, start: '2026-07-01' });
    expect(Number(writeSeq(db, w.e))).toBeGreaterThan(Number(before));
  });
});

describe('CHECK constraints refuse NULL-passing rows (§3.1, Addendum 1; each asserted as a refusal)', () => {
  it('moved_from: NULL on a moved version, and set on started or ended, are 23514', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-03-10' });
    const e1 = plantError(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first, reason: 'qa', movedFrom: null })!;
    expect(e1.code).toBe('23514');
    expect(e1.message).toMatch(/check constraint|feed version is not valid/);
    const e2 = plantError(db, w, { custodial: await fresh(), kind: 'started', start: '2026-03-10', movedFrom: '2026-03-01' })!;
    expect(e2.code).toBe('23514');
    expect(e2.message).toContain('check constraint');
    expect(spansOf(db, c)).toEqual([['2026-03-10', null]]);
  });
  it('the guard refuses a moved_from that is not the superseded start (B4 text), and admits the right one', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-03-10' });
    expectRefusal(plantError(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first, reason: 'qa', movedFrom: '2026-03-09' })!, T220.VERSION(c));
    expect(plantError(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first, reason: 'qa' }), 'the right moved_from').toBeNull();
    expect(currentOf(db, c).map((r) => [r.startsOn, r.movedFrom])).toEqual([['2026-03-01', '2026-03-10']]);
  });
  it('a moved version without a reason, a backfilled one with an actor, a started one without one, and the length bounds are each refused', async () => {
    const c = await fresh();
    const first = plantRange(db, w, { custodial: c, kind: 'started', start: '2026-03-10' });
    const noReason = plantError(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first })!;
    expect(noReason.code).toBe('23514');
    expect(noReason.message).toContain('check constraint');
    const d = await fresh();
    expect(plantError(db, w, { custodial: d, kind: 'backfilled', start: '2026-01-01', actor: w.owner.id })!.code).toBe('23514');
    expect(plantError(db, w, { custodial: d, kind: 'started', start: '2026-01-01', actor: null })!.code).toBe('23514');
    expect(plantError(db, w, { custodial: d, kind: 'backfilled', start: '2026-01-01', actor: null }), 'positive control').toBeNull();
    expect(plantError(db, w, { custodial: await fresh(), kind: 'started', start: '2026-01-01', end: '2025-12-31' })!.message, 'ends before it starts').toContain('check constraint');
    expect(plantError(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first, reason: '' })!.code).toBe('23514');
    expect(plantError(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first, reason: 'x'.repeat(501) })!.code, '501 code points').toBe('23514');
    expect(plantError(db, w, { custodial: c, kind: 'moved', start: '2026-03-01', supersedes: first, feedId: first, reason: 'x'.repeat(500) }), '500 is admitted').toBeNull();
  });
});

describe('who may touch the table (T10, SC2, SC11)', () => {
  it('poly_app: SELECT only; INSERT, UPDATE and DELETE are 42501 at the grant; poly_worker holds nothing', async () => {
    const c = await fresh();
    plantRange(db, w, { custodial: c, start: '2026-08-01' });
    for (const role of ['poly_app', 'poly_worker']) {
      const ins = `SET LOCAL ROLE ${role}; INSERT INTO public.custodial_feed_range (entity_id, custodial_account_id, feed_id, kind, starts_on, actor_user_id) VALUES ('${w.e}', '${c}', gen_random_uuid(), 'started', DATE '2027-01-01', '${w.owner.id}')`;
      expect(refused(db, ins).code, `${role} insert`).toBe('42501');
      expect(refused(db, `SET LOCAL ROLE ${role}; UPDATE public.custodial_feed_range SET ends_on = DATE '2027-01-01' WHERE custodial_account_id = '${c}'`).code, `${role} update`).toBe('42501');
      expect(refused(db, `SET LOCAL ROLE ${role}; DELETE FROM public.custodial_feed_range WHERE custodial_account_id = '${c}'`).code, `${role} delete`).toBe('42501');
    }
    expect(refused(db, `SET LOCAL ROLE poly_worker; SELECT 1 FROM public.custodial_feed_range`).code).toBe('42501');
    expect(spansOf(db, c)).toEqual([['2026-08-01', null]]);
  });
  it('poly_purge (Addendum 4): SELECT (entity_id) and DELETE only; a column other than entity_id is 42501; on a LIVE entity the guard refuses DELETE 42501 append-only', async () => {
    const c = await fresh();
    plantRange(db, w, { custodial: c, start: '2026-08-01' });
    expect(refused(db, `SET LOCAL ROLE poly_purge; SELECT reason FROM public.custodial_feed_range`).code).toBe('42501');
    expect(refused(db, `SET LOCAL ROLE poly_purge; SELECT starts_on FROM public.custodial_feed_range`).code).toBe('42501');
    expectRefusal(refused(db, `SET LOCAL ROLE poly_purge; DELETE FROM public.custodial_feed_range WHERE entity_id = '${w.e}'`), T220.GUARD_UPDATE);
    expect(spansOf(db, c)).toEqual([['2026-08-01', null]]);
  });
  it('the purge (Addendum 4): a purged entity\'s ranges are DELETED (counted, not waited on: a missing DELETE policy matches zero rows and raises nothing); a live entity\'s survive', async () => {
    const x = await world(db);
    const cx = (await custodialOf(db, x.e, x.owner.handle, 'checking', 'Purged')).custodial;
    const first = plantRange(db, x, { custodial: cx, kind: 'started', start: '2026-02-01' });
    plantRange(db, x, { custodial: cx, kind: 'ended', start: '2026-02-01', end: '2026-02-09', supersedes: first, feedId: first });
    const live = await fresh();
    plantRange(db, w, { custodial: live, start: '2026-02-01' });
    expect(one(db, `SELECT count(*) FROM public.custodial_feed_range WHERE entity_id = '${x.e}'`)).toBe('2');
    must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL, self_user_id = NULL WHERE id = '${x.e}'; COMMIT;`, db);
    must(`SET LOCAL ROLE poly_purge; DELETE FROM public.custodial_feed_range WHERE entity_id IN (SELECT id FROM public.entity WHERE purged_at IS NOT NULL)`, db);
    expect(one(db, `SELECT count(*) FROM public.custodial_feed_range WHERE entity_id = '${x.e}'`), 'the purged entity\'s ranges are gone').toBe('0');
    expect(spansOf(db, live), 'the live entity\'s survive').toEqual([['2026-02-01', null]]);
  });
  it('a direct UPDATE of provider_account.custodial_account_id as poly_app is 42501 (the revoke, SC11)', async () => {
    const c = await fresh();
    expect(refused(db, `SET LOCAL ROLE poly_app; UPDATE public.provider_account SET custodial_account_id = '${c}' WHERE id = '${w.providerAccount}'`).code).toBe('42501');
    expect(one(db, `SELECT custodial_account_id FROM public.provider_account WHERE id = '${w.providerAccount}'`)).toBe(w.custodial);
  });
});

describe('the lock and the FOUND assert (SC2, §7.1)', () => {
  it('an entity with no write-sequence row: a poly_journal insert is XX000 "has no write sequence", not a silent pass', async () => {
    const x = await world(db);
    const c = (await custodialOf(db, x.e, x.owner.handle, 'checking', 'NoSeq')).custodial;
    must(`DELETE FROM app.entity_write_seq WHERE entity_id = '${x.e}'`, db);
    try {
      expectRefusal(plantError(db, x, { custodial: c, start: '2026-08-01' })!, T220.NO_SEQ(x.e));
    } finally {
      must(`INSERT INTO app.entity_write_seq (entity_id, seq) VALUES ('${x.e}', 0) ON CONFLICT DO NOTHING`, db);
    }
    expect(spansOf(db, c)).toEqual([]);
  });
});
