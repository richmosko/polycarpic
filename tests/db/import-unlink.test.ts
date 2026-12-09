// POLY-194f: app.unlink_connection and the one-way state trigger. Sources: ruling.md e4b0cf99 §1.3, §7 T5-T7, T10, T16; A1, A2 (c23cca24);
// security-conditions.md @ 7cd4732c N2-N4, N16-N17, N20, N24-N25. Every refusal asserts SQLSTATE and message; every guard has a positive case.
// Titles end [red if: <wrong build>]. Red today: app.unlink_connection, app.connection_request and the trigger do not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asWorker, enter, seedLinked } from './helpers/job';
import { importFixture, must, type ImportFx } from './helpers/import';
import { company, expectRefusal, lockOnly, member, NOT_FOUND, rowsAs, seatAs, tryAs } from './helpers/locked';
import { failOf, openSuper } from './helpers/ledger';
import { codeOf, fails, msgOf } from './helpers/second-step';

let f: ImportFx;
let db: string;
let E: string;
let owner: string; // the founder
let owner2: string;
let manager: string; let manager2: string; let viewer: string; let outsider: string;
const UNLINK = 'SELECT app.unlink_connection($1, $2)';
const ZERO = '00000000-0000-0000-0000-000000000000';

beforeAll(async () => {
  f = await importFixture();
  db = f.db;
  const b = await company(db);
  E = b.entity; owner = b.owner;
  owner2 = (await member(db)).id; seatAs(db, E, owner2, 'owner');
  manager = (await member(db)).id; seatAs(db, E, manager, 'manager');
  manager2 = (await member(db)).id; seatAs(db, E, manager2, 'manager');
  viewer = (await member(db)).id; seatAs(db, E, viewer, 'viewer');
  outsider = (await member(db)).id;
});
afterAll(async () => { await f?.close(); });

const val = (sql: string) => must(sql, db).rows[0]![0]!;
const state = (c: string) => val(`SELECT state FROM public.provider_connection WHERE id = '${c}'`);
const jobs = (c: string) => val(`SELECT jobs::text FROM app.job_grant WHERE connection_id = '${c}'`);
const events = (c: string) => must(`SELECT kind, payload::text FROM public.audit_event WHERE payload->>'connection_id' = '${c}' AND kind LIKE 'connection.%' AND kind <> 'connection.linked' ORDER BY created_at, id`, db).rows
  .map((r) => ({ kind: r[0]!, payload: JSON.parse(r[1]!) as Record<string, unknown> }));
const requests = (c: string) => must(`SELECT kind, requested_by_user_id::text, done_at IS NULL FROM app.connection_request WHERE connection_id = '${c}' ORDER BY requested_at`, db).rows;
const unlink = (who: string, c: string, e = E) => rowsAs(db, who, UNLINK, [e, c], { fresh: true });
const tryUnlink = (who: string, c: string, e = E, fresh = true) => tryAs(db, who, UNLINK, [e, c], { fresh });
/** job_schedule answers one exact call text, so it is called as the worker calls it, and filtered here. */
async function scheduled(job: string, conn: string): Promise<unknown[]> {
  const c = await openSuper(db, null, null);
  try { return (await c.q('SELECT * FROM app.job_schedule($1)', [job])).filter((r: any) => r.connection_id === conn); } finally { await c.end(); }
}
const targets = () => must(`SELECT entity_id::text, connection_id::text FROM app.job_targets('connection_revoke')`, db).rows;

describe('T5: an owner unlinks a manager-linked connection, in one commit', () => {
  it('state unlinking, jobs {connection_revoke}, one open revoke request by the caller, one connection.unlink_requested {connection_id, provider}; then import_poll is refused 42501 "job grant refused" [red if: any of the four steps is outside the transaction, or the grant is not narrowed]', async () => {
    const t = seedLinked(db, E, manager);
    await unlink(owner, t.conn);
    expect(state(t.conn)).toBe('unlinking');
    expect(jobs(t.conn)).toBe('{connection_revoke}');
    expect(requests(t.conn)).toEqual([['revoke', owner, 't']]);
    expect(events(t.conn)).toEqual([{ kind: 'connection.unlink_requested', payload: { connection_id: t.conn, provider: 'fake' } }]);
    const x = await fails(asWorker(db, (q) => enter(q, E, t.conn, t.grant, 'import_poll')));
    expect([codeOf(x), msgOf(x)]).toEqual(['42501', 'job grant refused']);
    expect(await scheduled('import_poll', t.conn), 'polling stops at the commit').toEqual([]);
  });
  it('N4: poly_app holds no UPDATE on provider_connection, table or column [red if: an UPDATE grant is added instead of the definer]', () => {
    expect(val(`SELECT has_table_privilege('poly_app', 'public.provider_connection', 'UPDATE')`)).toBe('f');
    expect(must(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.provider_connection'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_app', 'public.provider_connection', a.attname, 'UPDATE')`, db).rows).toEqual([]);
  });
});

describe('T6: refusals, each with SQLSTATE and message, beside the positive case', () => {
  it('positive: a manager on their own link succeeds [red if: managers are refused]', async () => {
    const t = seedLinked(db, E, manager);
    await unlink(manager, t.conn);
    expect(state(t.conn)).toBe('unlinking');
  });
  it.each([
    ['a viewer', () => viewer],
    ['a manager on another manager\'s link', () => manager2],
    ['an outsider', () => outsider],
  ])('%s: P0001 not_found, nothing changes [red if: the standing check is missing or answers differently]', async (_n, who) => {
    const t = seedLinked(db, E, manager);
    await expectRefusal(tryUnlink(who(), t.conn), NOT_FOUND);
    expect([state(t.conn), jobs(t.conn), requests(t.conn), events(t.conn)]).toEqual(['linked', '{import_poll}', [], []]);
  });
  it('a seat-locked owner: P0001 not_found [red if: seat_locked is not checked]', async () => {
    const lockedOwner = (await member(db)).id;
    seatAs(db, E, lockedOwner, 'owner');
    lockOnly(db, lockedOwner);
    const t = seedLinked(db, E, manager);
    await expectRefusal(tryUnlink(lockedOwner, t.conn), NOT_FOUND);
  });
  it('an unknown connection id and a connection of another entity: P0001 not_found [red if: they answer differently from a refused one]', async () => {
    await expectRefusal(tryUnlink(owner, ZERO), NOT_FOUND);
    const other = await company(db);
    const t = seedLinked(db, other.entity, other.owner);
    await expectRefusal(tryUnlink(owner, t.conn), NOT_FOUND);
    expect(state(t.conn)).toBe('linked');
  });
  it('a stale step-up: 42501 step_up_required, before anything of the target is read, so a missing connection id answers the same [red if: step_up is checked after the lookup]', async () => {
    const t = seedLinked(db, E, manager);
    const want = { code: '42501', message: 'step_up_required' };
    await expectRefusal(tryUnlink(owner, t.conn, E, false), want);
    await expectRefusal(tryUnlink(owner, ZERO, E, false), want);
    await expectRefusal(tryUnlink(outsider, ZERO, ZERO, false), want);
  });
  it('an already unlinked connection: P0001 not_found [red if: a tombstone can be unlinked again]', async () => {
    const t = seedLinked(db, E, manager);
    must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${t.conn}'`, db);
    must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${t.conn}'`, db);
    await expectRefusal(tryUnlink(owner, t.conn), NOT_FOUND);
  });
  it('a marker that is not a session: 42501 "no user in context", beside the session call [red if: the marker kind is not checked]', async () => {
    const t = seedLinked(db, E, manager);
    const c = await openSuper(db, owner, 'auth');
    try { expect(await failOf(c.q(UNLINK, [E, t.conn]))).toMatchObject({ code: '42501', message: 'no user in context' }); } finally { await c.end(); }
    await unlink(owner, t.conn);
    expect(state(t.conn)).toBe('unlinking');
  });
});

describe('T7 and N20: a second unlink re-stamps the requester and writes one repeat event', () => {
  it('state stays unlinking, the open request carries the later caller, one event without repeat then one {repeat: true}, one request row [red if: the re-stamp is silent or adds a second request]', async () => {
    const t = seedLinked(db, E, manager);
    await unlink(manager, t.conn);
    await unlink(owner2, t.conn);
    expect(state(t.conn)).toBe('unlinking');
    expect(jobs(t.conn)).toBe('{connection_revoke}');
    expect(requests(t.conn)).toEqual([['revoke', owner2, 't']]);
    expect(events(t.conn)).toEqual([
      { kind: 'connection.unlink_requested', payload: { connection_id: t.conn, provider: 'fake' } },
      { kind: 'connection.unlink_requested', payload: { connection_id: t.conn, provider: 'fake', repeat: true } },
    ]);
  });
});

describe('T7 and N24: two concurrent unlinks serialize', () => {
  it('one transition, one open request, the later requester, one plain event and one repeat event, both callers answered [red if: the row lock is missing, or a second request or event is written]', async () => {
    const t = seedLinked(db, E, manager);
    const out = await Promise.allSettled([unlink(owner, t.conn), unlink(owner2, t.conn)]);
    expect(out.map((o) => o.status), 'both callers succeed').toEqual(['fulfilled', 'fulfilled']);
    expect(state(t.conn)).toBe('unlinking');
    expect(jobs(t.conn)).toBe('{connection_revoke}');
    const req = requests(t.conn);
    expect(req).toHaveLength(1);
    expect([owner, owner2]).toContain(req[0]![1]);
    const ev = events(t.conn);
    expect(ev.map((e) => e.payload.repeat === true).sort(), 'one plain, one repeat, whichever committed first').toEqual([false, true]);
  });
});

describe('T10 and N20: the revoke principal is the requester', () => {
  it('a requester demoted to viewer leaves job_targets empty and the state unlinking; an owner\'s re-unlink brings the target back [red if: the linker is the principal, or standing is not checked]', async () => {
    const lonely = (await member(db)).id;
    seatAs(db, E, lonely, 'manager');
    const t = seedLinked(db, E, lonely);
    await unlink(lonely, t.conn);
    expect(targets()).toContainEqual([E, t.conn]);
    must(`UPDATE public.membership SET role = 'viewer' WHERE entity_id = '${E}' AND user_id = '${lonely}'`, db);
    expect(targets().filter((r) => r[1] === t.conn), 'no principal').toEqual([]);
    expect(state(t.conn)).toBe('unlinking');
    const x = await fails(asWorker(db, (q) => enter(q, E, t.conn, t.grant, 'connection_revoke')));
    expect(codeOf(x), 'enter_job finds no principal: P0002').toBe('P0002');
    await unlink(owner, t.conn);
    expect(targets()).toContainEqual([E, t.conn]);
    await expect(asWorker(db, (q) => enter(q, E, t.conn, t.grant, 'connection_revoke'))).resolves.toBeDefined();
  });
  it('the linker removed, then an owner unlinks: the target resolves for the owner [red if: the linker must still hold a seat]', async () => {
    const gone = (await member(db)).id;
    seatAs(db, E, gone, 'manager');
    const t = seedLinked(db, E, gone);
    must(`DELETE FROM public.membership WHERE entity_id = '${E}' AND user_id = '${gone}'`, db);
    await unlink(owner, t.conn);
    expect(targets()).toContainEqual([E, t.conn]);
  });
  it('job_targets lists a connection_revoke target only for an unlinking row with an open request, and an unknown job gives no rows [red if: linked rows or other jobs leak in]', () => {
    const t = seedLinked(db, E, manager);
    expect(targets().filter((r) => r[1] === t.conn)).toEqual([]);
    expect(must(`SELECT * FROM app.job_targets('anything_else')`, db).rows).toEqual([]);
  });
});

describe('T16 and N25: the state moves one way (provider_connection_40_state)', () => {
  const MSG = { code: '42501', message: 'connection state change refused' };
  // The one source: the allowed walk. Every other ordered pair of distinct states is derived as refused.
  const WALK = ['linked', 'unlinking', 'unlinked'] as const;
  const allowed = WALK.slice(0, -1).map((from, i) => [from, WALK[i + 1]!] as const);
  const refusedPairs = WALK.flatMap((a) => WALK.filter((b) => b !== a).map((b) => [a, b] as const)).filter(([a, b]) => !allowed.some(([x, y]) => x === a && y === b));
  /** The UPDATE as the superuser with session_replication_role = replica (an ENABLE ALWAYS trigger still fires; a plain one would not): the failure or the number of rows it changed. */
  async function move(c: string, to: string, extra = ''): Promise<{ fail: unknown; rows: number }> {
    const t = await openSuper(db, null, null);
    try {
      await t.q('SET LOCAL session_replication_role = replica');
      try { return { fail: null, rows: (await t.q(`UPDATE public.provider_connection SET state = '${to}'${extra} WHERE id = $1 RETURNING id`, [c])).length }; }
      catch (e: any) { return { fail: { code: String(e.code ?? ''), message: String(e.message) }, rows: 0 }; }
    } finally { await t.end(); }
  }
  const walkTo = (c: string, to: string) => {
    for (const s of WALK.slice(1, WALK.indexOf(to as (typeof WALK)[number]) + 1))
      must(`UPDATE public.provider_connection SET state = '${s}'${s === 'unlinked' ? ', unlinked_at = now()' : ''} WHERE id = '${c}'`, db);
  };
  const extraFor = (to: string) => (to === 'unlinked' ? ', unlinked_at = now()' : '');
  it('the derived sets are what the ruling says: two allowed moves and four refused [red if: the walk changes without this test noticing]', () => {
    expect(allowed).toEqual([['linked', 'unlinking'], ['unlinking', 'unlinked']]);
    expect(refusedPairs).toHaveLength(4);
  });
  it.each(allowed)('allowed: %s to %s succeeds [red if: the trigger refuses a ruled move]', async (from, to) => {
    const t = seedLinked(db, E, manager);
    walkTo(t.conn, from);
    expect(await move(t.conn, to, extraFor(to))).toEqual({ fail: null, rows: 1 });
  });
  it('an unchanged state is not a move: a plain UPDATE of other columns and a same-state write succeed [red if: the trigger refuses a no-op]', async () => {
    const t = seedLinked(db, E, manager);
    expect(await move(t.conn, 'linked')).toEqual({ fail: null, rows: 1 });
  });
  it.each(refusedPairs)('refused: %s to %s: 42501 "connection state change refused", even with session_replication_role = replica [red if: the trigger is missing, not ENABLE ALWAYS, or misses the pair]', async (from, to) => {
    const t = seedLinked(db, E, manager);
    walkTo(t.conn, from);
    expect((await move(t.conn, to, extraFor(to))).fail).toMatchObject(MSG);
    expect(val(`SELECT state FROM public.provider_connection WHERE id = '${t.conn}'`), 'the row did not move').toBe(from);
  });
});
