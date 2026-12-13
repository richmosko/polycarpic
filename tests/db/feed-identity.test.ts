// POLY-220 seceng-build-review N2: map_provider_account and move_feed_start refuse a transaction whose identity is not a session, as unlink_connection does,
// as their first check: 42501 'no user in context', before step-up and before any read. Red without the check: the map commits (a tracked-only write), and the move
// answers step_up_required instead.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { open, type Conn } from './helpers/founder';
import { sessionWithHandle } from './helpers/handle';
import { one, world, type World } from './helpers/posting';
import { plantRange, trackedOf, unfed } from './helpers/feeds';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const caught = async (p: Promise<unknown>): Promise<{ code: string; message: string } | null> => p.then(() => null, (x: any) => ({ code: String(x?.code), message: String(x?.message) }));
/** A transaction as the owner under a job's identity kind (not a session), then poly_app: what a worker's context looks like to a definer. */
async function asJob(kind: string): Promise<Conn> {
  const c = await open(db, { role: 'super' });
  await c.q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, $2)`, [w.owner.id, kind]);
  await c.q('SET LOCAL ROLE poly_app');
  return c;
}
/** The two definers without the session-kind check, inside the open transaction only (DDL rolls back with it): the fault the tests above must see. */
async function withoutTheCheck(c: Conn): Promise<void> {
  await c.q(`DO $m$ DECLARE r record; d text; n text;
    BEGIN FOR r IN SELECT oid FROM pg_proc WHERE pronamespace = 'app'::regnamespace AND proname IN ('map_provider_account', 'move_feed_start') LOOP
      d := pg_get_functiondef(r.oid); n := replace(d, $x$v_kind IS DISTINCT FROM 'session'$x$, 'false');
      IF n = d THEN RAISE EXCEPTION 'the session-kind check was not found in %', r.oid::regprocedure; END IF;
      EXECUTE n; END LOOP; END $m$`);
}
const KINDS = ['system:qa_probe', 'web', 'signup'];

describe('a definer refuses an identity that is not a session', () => {
  for (const kind of KINDS) {
    it(`map_provider_account under kind ${kind}: 42501 "no user in context", and nothing is written  [red without the check: the tracked-only write commits]`, async () => {
      const f = await unfed(w);
      expect(trackedOf(db, f.pa), 'the fixture starts tracked, so an unmap would change it').toBe(true);
      const c = await asJob(kind);
      const r = await caught(c.q('SELECT app.map_provider_account($1, $2, NULL::uuid, NULL::date)', [w.e, f.pa]));
      expect([r?.code, r?.message]).toEqual(['42501', 'no user in context']);
      await c.end();
      expect(trackedOf(db, f.pa), 'the row is as it was').toBe(true);
    });
    it(`move_feed_start under kind ${kind}: 42501 "no user in context", not step_up_required`, async () => {
      const f = await unfed(w);
      plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-05-20' });
      const c = await asJob(kind);
      const r = await caught(c.q('SELECT app.move_feed_start($1, $2, $3::date, $4)', [w.e, f.custodial, '2026-05-10', 'qa']));
      expect([r?.code, r?.message]).toEqual(['42501', 'no user in context']);
      await c.end();
    });
  }
  it('positive control: a session identity with a fresh step-up passes the same two calls', async () => {
    const f = await unfed(w);
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-06-20' });
    const c = await open(db, { role: 'poly_app', user: w.owner.id, session: sessionWithHandle(db, w.owner.id, { fresh: true }).id });
    await c.q('SELECT app.move_feed_start($1, $2, $3::date, $4)', [w.e, f.custodial, '2026-06-10', 'qa']);
    expect(await c.commit()).toBeNull();
    await c.end();
    expect(one(db, `SELECT starts_on::text FROM public.custodial_feed_current WHERE custodial_account_id = '${f.custodial}'`)).toBe('2026-06-10');
  });

  it('the fault: with the check removed in the transaction only, the unmap commits its write and the move answers step_up_required (so the tests above can fail)', async () => {
    const f = await unfed(w);
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start: '2026-07-20' });
    const c = await open(db, { role: 'super' });
    await c.q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, 'system:qa_probe')`, [w.owner.id]);
    await withoutTheCheck(c);
    await c.q('SET LOCAL ROLE poly_app');
    const map = await caught(c.q('SELECT app.map_provider_account($1, $2, NULL::uuid, NULL::date)', [w.e, f.pa]));
    expect(map, 'without the check the unmap is admitted').toBeNull();
    await c.end(); // rolled back: the check is still in the database
    const d = await open(db, { role: 'super' });
    await d.q(`INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), $1, NULL, 'system:qa_probe')`, [w.owner.id]);
    await withoutTheCheck(d);
    await d.q('SET LOCAL ROLE poly_app');
    const move = await caught(d.q('SELECT app.move_feed_start($1, $2, $3::date, $4)', [w.e, f.custodial, '2026-07-10', 'qa']));
    expect(move?.message, 'without the check the move gets as far as step-up').toContain('step_up_required');
    await d.end();
    const e = await asJob('system:qa_probe');
    const back = await caught(e.q('SELECT app.move_feed_start($1, $2, $3::date, $4)', [w.e, f.custodial, '2026-07-10', 'qa']));
    expect(back?.message, 'the plant did not outlive its transaction').toBe('no user in context');
    await e.end();
  });
});
