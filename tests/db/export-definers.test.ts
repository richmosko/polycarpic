// POLY-110 R5 (arch-ruling.md R5.1-R5.4, Addendum 1 RV4; security-conditions S1, S2, S4, S5, S12, S14, S15, S17, A5, A7, C2):
// app.begin_export and app.complete_export, called as poly_app on a real marker. Expected SQLSTATEs and messages are the ruling's, from helpers/export.ts.
// Order of the begin checks (S1): seat lock, then step-up, then role; nothing of the target is read before the step-up.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must as sql } from './helpers/sql';
import { psql } from './helpers/pg';
import { personOf } from './helpers/founder';
import { sessionWithHandle } from './helpers/handle';
import { lockOnly, sharedEntity, type Shared } from './helpers/locked';
import { BEGIN_SQL, COMPLETE_SQL, REFUSE, appTx, begunRows, exportEvents, exportMails, freshOwner, exportWorld, sessionAged, storedHead, writeSeq, type ExportWorld } from './helpers/export';
import { world } from './helpers/posting';
import { connect, disconnect, api, signedIn } from './helpers/web-api';

let db: string;
let x: ExportWorld;
let sh: Shared;
beforeAll(async () => { db = cloneMigrated(); connect(db); x = await exportWorld(db); sh = await sharedEntity(db); });
afterAll(() => disconnect());

const SHA = 'a'.repeat(64);
const one = (s: string): string => sql(s, db).rows[0]![0]!;
const refused = (r: { code: string; message: string } | null, want: readonly [string, string], label = '') => expect(r, label).toEqual({ code: want[0], message: want[1] });
const sessionOf = (user: { id: string }, o: { fresh?: boolean; recentSecondsAgo?: number } = {}) => sessionWithHandle(db, user.id, o).handle;

describe('R5.3 begin_export: the positive case and what it returns', () => {
  it('a stepped-up owner in REPEATABLE READ gets {marker, journal_number, entry_hash, alg_version} equal to the stored head and the write sequence  [red: marker or head read in another snapshot, or wrong columns]', async () => {
    const t = await appTx(db, x.w.owner.handle);
    try {
      const r = await t.q(BEGIN_SQL, [x.w.e]);
      expect(r).toHaveLength(1);
      const head = storedHead(db, x.w.e)!;
      expect(head, 'the fixture posted entries').not.toBeNull();
      expect({ journal_number: String(r[0].journal_number), entry_hash: r[0].entry_hash, alg_version: Number(r[0].alg_version) }).toEqual(head);
      expect(String(r[0].marker)).toBe(writeSeq(db, x.w.e));
    } finally { await t.end(); }
  });
  it('an entity with no posted entries returns a null head (journal_number, entry_hash, alg_version all null) and its marker', async () => {
    // POLY-209: bare keeps this fixture's chart as before 0060
    const made = await api('POST', '/api/v1/entities', { handle: x.w.owner.handle, body: { name: 'empty books', type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
    expect(made.status, made.text).toBe(201);
    const t = await appTx(db, x.w.owner.handle);
    try {
      const r = await t.q(BEGIN_SQL, [made.body.id]);
      expect(r).toHaveLength(1);
      expect([r[0].journal_number, r[0].entry_hash, r[0].alg_version]).toEqual([null, null, null]);
      expect(String(r[0].marker)).toBe(writeSeq(db, made.body.id));
    } finally { await t.end(); }
  });
});

describe('R5.3 / S1 / S2 the check order: lock, step-up, role  [red: role check removed or owner->manager; seat_locked removed]', () => {
  const begin = async (handle: string, entity: string) => { const t = await appTx(db, handle); try { return await t.fail(BEGIN_SQL, [entity]); } finally { await t.end(); } };
  it('a stepped-up viewer, manager, non-member and an unknown entity id each get not_found / P0001  [red: 403 for a viewer, role check removed]', async () => {
    for (const who of [x.w.viewer, x.w.manager, x.w.outsider]) refused(await begin(sessionOf(who, { fresh: true }), x.w.e), REFUSE.notFound, who.name);
    refused(await begin(x.w.owner.handle, crypto.randomUUID()), REFUSE.notFound, 'unknown id');
  });
  it('a viewer or manager with NO step-up gets step_up_required first (the step-up check precedes the role check, S1 step 2 before 3)', async () => {
    for (const who of [x.w.viewer, x.w.manager]) refused(await begin(sessionOf(who), x.w.e), REFUSE.stepUp, who.name);
  });
  it('an owner who is not stepped up gets step_up_required / 42501', async () => {
    refused(await begin(sessionOf(x.w.owner), x.w.e), REFUSE.stepUp);
  });
  it('S5: a stamp 301 s old is refused; a stamp 299 s old is allowed; a fresh sign-in with no stamp is refused; another session\'s stamp does not help  [red: recent_auth_ok() replaced by true, window widened to 301 s]', async () => {
    refused(await begin(sessionAged(db, x.w.owner, 301), x.w.e), REFUSE.stepUp, '301 s');
    expect(await begin(sessionAged(db, x.w.owner, 299), x.w.e), '299 s').toBeNull();
    refused(await begin(sessionAged(db, x.w.owner, null), x.w.e), REFUSE.stepUp, 'no stamp (a sign-in two minutes ago is not a step-up)');
    sessionAged(db, x.w.owner, 1); // another session of the same user holds a fresh stamp
    refused(await begin(sessionAged(db, x.w.owner, null), x.w.e), REFUSE.stepUp, 'another session\'s stamp');
  });
  it('S2: a locked owner gets not_found / P0001 whether or not stepped up (the lock precedes the step-up)  [red: seat_locked check removed]', async () => {
    lockOnly(db, sh.locked.owner.id);
    for (const fresh of [true, false]) {
      const h = sessionWithHandle(db, sh.locked.owner.id, fresh ? { fresh: true } : {}).handle;
      refused(await begin(h, sh.entity), REFUSE.notFound, `locked owner, stepped up: ${fresh}`);
    }
    // positive control: the enrolled twin owner, stepped up, may begin
    expect(await begin(sessionWithHandle(db, sh.twin.owner.id, { fresh: true }).handle, sh.entity)).toBeNull();
  });
  it('a no-MFA owner of a trust is seat-locked first: not_found, not step_up_required (the lock is checked first, 0043)', async () => {
    const u = signedIn(db, { enrolled: false, name: 'No MFA trust' });
    const own = (await world(db)).e; // its own trust: no seat added to the shared world
    sql(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${own}', '${u.id}', 'owner')`, db);
    refused(await begin(sessionWithHandle(db, u.id).handle, own), REFUSE.notFound);
  });
  it('a user with no second-step method cannot step up: step_up_required (the page sends them to MFA set-up, S2)', async () => {
    const u = signedIn(db, { enrolled: false, name: 'No MFA' });
    // an own-person entity: the seat lock answers not_found first on a trust (0043 seat_locked), so the step-up refusal is reached only here.
    const own = await personOf(db, u.id);
    sql(`INSERT INTO public.membership (entity_id, user_id, role) SELECT '${own}', '${u.id}', 'owner' WHERE NOT EXISTS (SELECT 1 FROM public.membership WHERE entity_id = '${own}' AND user_id = '${u.id}')`, db);
    expect(one(`SELECT second_step_at IS NULL FROM public."user" WHERE id = '${u.id}'`)).toBe('t');
    refused(await begin(sessionWithHandle(db, u.id).handle, own), REFUSE.stepUp);
  });
});

describe('R5.3 begin_export: snapshot, one at a time, once per transaction', () => {
  it('READ COMMITTED is refused export_needs_snapshot / 42501; REPEATABLE READ and SERIALIZABLE are allowed  [red: export run in READ COMMITTED]', async () => {
    for (const [iso, ok] of [['READ COMMITTED', false], ['REPEATABLE READ', true], ['SERIALIZABLE', true]] as const) {
      const t = await appTx(db, x.w.owner.handle, iso);
      try { const r = await t.fail(BEGIN_SQL, [x.w.e]); if (ok) expect(r, iso).toBeNull(); else refused(r, REFUSE.needsSnapshot, iso); } finally { await t.end(); }
    }
  });
  it('a second begin in the same transaction is refused export_begun / 42501', async () => {
    const t = await appTx(db, x.w.owner.handle);
    try { expect(await t.fail(BEGIN_SQL, [x.w.e])).toBeNull(); refused(await t.fail(BEGIN_SQL, [x.w.e]), REFUSE.begun); } finally { await t.end(); }
  });
  it('a second export on the same entity while one is open is refused export_in_progress / 55P03, with nothing written; once the first ends it passes (A7)', async () => {
    const a = await appTx(db, x.w.owner.handle);
    const b = await appTx(db, sessionOf(x.coOwner, { fresh: true }));
    try {
      expect(await a.fail(BEGIN_SQL, [x.w.e])).toBeNull();
      refused(await b.fail(BEGIN_SQL, [x.w.e]), REFUSE.inProgress, 'concurrent');
      expect(exportEvents(db, x.w.e)).toEqual([]);
    } finally { await a.end(); await b.end(); }
    const c = await appTx(db, sessionOf(x.coOwner, { fresh: true }));
    try { expect(await c.fail(BEGIN_SQL, [x.w.e]), 'after the first ended').toBeNull(); } finally { await c.end(); }
  });
  it('the lock is per entity: an export on A does not block an export on B', async () => {
    const a = await appTx(db, x.w.owner.handle);
    const b = await appTx(db, x.w.owner.handle);
    try { expect(await a.fail(BEGIN_SQL, [x.w.e])).toBeNull(); expect(await b.fail(BEGIN_SQL, [x.b.e])).toBeNull(); } finally { await a.end(); await b.end(); }
  });
});

describe('R5.4 complete_export: bound to a begun export (S15), the event (S14, C2), the owners\' mail (A4)', () => {
  const complete = (t: Awaited<ReturnType<typeof appTx>>, entity: string, sha = SHA, bytes = 1234) => t.fail(COMPLETE_SQL, [entity, sha, bytes]);
  it('with no begun export it is refused export_not_begun / 42501 and writes nothing  [red: the definer accepts a SHA-256 with no begun export]', async () => {
    const before = exportEvents(db, x.w.e).length;
    const t = await appTx(db, x.w.owner.handle);
    try { refused(await complete(t, x.w.e), REFUSE.notBegun); } finally { await t.end(); }
    expect(exportEvents(db, x.w.e)).toHaveLength(before);
  });
  it('a begin by another session, another user, or on another entity does not authorise it', async () => {
    const a = await appTx(db, x.w.owner.handle);
    const other = await appTx(db, x.w.owner.handle);
    try {
      expect(await a.fail(BEGIN_SQL, [x.w.e])).toBeNull();
      refused(await complete(other, x.w.e), REFUSE.notBegun, 'another transaction of the same user');
      refused(await complete(a, x.b.e), REFUSE.notBegun, 'another entity');
    } finally { await a.end(); await other.end(); }
  });
  it('a bad SHA-256 is refused export_bad_sha256 / 22023 and bytes null or <= 0 export_bad_bytes / 22023; the begun row stays usable; with no begun export export_not_begun comes first (A2.1)', async () => {
    const nb = await appTx(db, x.w.owner.handle);
    try { refused(await complete(nb, x.w.e, 'A'.repeat(64), 0), REFUSE.notBegun, 'not_begun is checked before the arguments'); } finally { await nb.end(); }
    const t = await appTx(db, x.w.owner.handle);
    try {
      expect(await t.fail(BEGIN_SQL, [x.w.e])).toBeNull();
      for (const sha of ['A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), '', null]) refused(await t.fail(COMPLETE_SQL, [x.w.e, sha, 5]), ['22023', 'export_bad_sha256'], `sha ${String(sha).slice(0, 8)}`);
      for (const bytes of [0, -1, null]) refused(await t.fail(COMPLETE_SQL, [x.w.e, SHA, bytes]), ['22023', 'export_bad_bytes'], `bytes ${bytes}`);
      expect(await complete(t, x.w.e), 'then a good call passes').toBeNull();
    } finally { await t.end(); }
  });
  it('a complete event: payload is exactly {sha256, bytes, format_version, marker, head}; actor is the caller; every owner gets one outbox row; a second call is refused; nothing is written until COMMIT', async () => {
    const e = x.w.e;
    const marker = writeSeq(db, e);
    const head = storedHead(db, e)!;
    const t = await appTx(db, x.w.owner.handle);
    let id: string;
    try {
      expect(await t.fail(BEGIN_SQL, [e])).toBeNull();
      id = (await t.q(COMPLETE_SQL, [e, SHA, 4321]))[0].id;
      refused(await complete(t, e), REFUSE.notBegun, 'consumed: a second complete');
      expect(exportEvents(db, e), 'not visible before COMMIT').toEqual([]);
      await t.commit();
    } finally { await t.end(); }
    const ev = exportEvents(db, e);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.id).toBe(id);
    expect(ev[0]!.actor_user_id).toBe(x.w.owner.id);
    expect(Object.keys(ev[0]!.payload).sort(), 'C2: no per-table counts, no file name, no entity name').toEqual(['bytes', 'format_version', 'head', 'marker', 'sha256']);
    expect(ev[0]!.payload).toMatchObject({ sha256: SHA, bytes: 4321, format_version: 1, head });
    expect(String(ev[0]!.payload.marker)).toBe(marker);
    expect(writeSeq(db, e), 'the export\'s own writes bump nothing (B4)').toBe(marker);
    const mails = exportMails(db, e);
    expect(mails.map((m) => m.user_id).sort()).toEqual([x.w.owner.id, x.coOwner.id].sort());
    // Addendum I6 condition 1: through the real path, mail goes to exactly E's owners: no viewer, no manager, no owner of another entity
    expect(mails.map((m) => m.user_id), 'no viewer or manager').not.toEqual(expect.arrayContaining([x.w.viewer.id]));
    expect(mails.map((m) => m.user_id)).not.toContain(x.w.manager.id);
    expect(exportMails(db, x.b.e).map((m) => m.user_id).filter((u) => u !== x.w.owner.id && u !== x.coOwner.id), 'no mail to entity B\'s other people').toEqual([]);
    for (const m of mails) {
      expect(Object.keys(m.payload).sort()).toEqual(['at', 'entity_name', 'event_id', 'exporter_user_id', 'head', 'sha256']);
      expect(m.payload).toMatchObject({ event_id: id, exporter_user_id: x.w.owner.id, sha256: SHA, head });
      expect(JSON.stringify(m.payload), 'C1: no exporter name in the outbox payload').not.toContain(x.w.owner.name);
    }
  });
  it('I2: begin_export then COMMIT with no complete_export is refused 55000 export_not_completed and leaves no export_begun row; begin, complete, COMMIT succeeds  [red: the trigger dropped: the COMMIT succeeds with one row left]', async () => {
    const w = await exportWorld(db);
    const owner = freshOwner(w.w);
    const t = await appTx(db, owner);
    let err: any = null;
    let began: unknown;
    try { began = await t.fail(BEGIN_SQL, [w.w.e]); if (began === null) await t.commit().catch((e: any) => { err = e; }); } finally { await t.end(); }
    expect(began, 'begin_export itself succeeded').toBeNull();
    expect(err, 'the COMMIT was refused (the fault fired)').not.toBeNull();
    expect([err.code, err.message]).toEqual(['55000', 'export_not_completed']);
    expect(begunRows(db), 'zero rows remain').toBe(0);
    const ok = await appTx(db, freshOwner(w.w));
    try { expect(await ok.fail(BEGIN_SQL, [w.w.e])).toBeNull(); await ok.q(COMPLETE_SQL, [w.w.e, SHA, 1]); await ok.commit(); } finally { await ok.end(); }
    expect([begunRows(db), exportEvents(db, w.w.e).length], 'positive case: committed, no row left, one event').toEqual([0, 1]);
  });
  const rowsOf = (q: string) => sql(q, db).rows.map((r) => r[0]!);
  it('I5: export_begun_90_completed_by_commit is a deferred constraint trigger, enabled O (not ALWAYS), running app.refuse_open_export owned by poly_govern with search_path empty, and is off the drill list', () => {
    expect(rowsOf(`SELECT t.tgenabled::text || ':' || t.tgfoid::regproc::text || ':' || t.tgdeferrable::text || ':' || t.tginitdeferred::text || ':' || (t.tgconstraint <> 0)::text FROM pg_trigger t WHERE t.tgrelid = 'app.export_begun'::regclass AND t.tgname = 'export_begun_90_completed_by_commit'`))
      .toEqual(['O:app.refuse_open_export:true:true:true']);
    expect(rowsOf(`SELECT pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ','), '') FROM pg_proc p WHERE p.oid = 'app.refuse_open_export()'::regprocedure`)).toEqual(['poly_govern:true:search_path=""']);
    expect(rowsOf(`SELECT count(*) FROM pg_proc p JOIN pg_roles r ON true WHERE p.oid = 'app.refuse_open_export()'::regprocedure AND r.rolcanlogin AND has_function_privilege(r.rolname, p.oid, 'EXECUTE') AND NOT r.rolsuper`)).toEqual(['0']);
  });
  it('a seat-locked owner of the entity is among the recipients: every owner gets the mail, locked or not (seceng, item 7)', async () => {
    const w = await exportWorld(db);
    lockOnly(db, w.coOwner.id);
    const t = await appTx(db, w.w.owner.handle);
    try { expect(await t.fail(BEGIN_SQL, [w.w.e])).toBeNull(); await t.q(COMPLETE_SQL, [w.w.e, SHA, 1]); await t.commit(); } finally { await t.end(); }
    expect(exportMails(db, w.w.e).map((m) => m.user_id).sort()).toEqual([w.w.owner.id, w.coOwner.id].sort());
  });
  it('a transaction rolled back after complete leaves no event and no mail (S16, A5)', async () => {
    const e = x.b.e;
    const evs = exportEvents(db, e).length;
    const mails = exportMails(db, e).length;
    const t = await appTx(db, x.w.owner.handle);
    try { expect(await t.fail(BEGIN_SQL, [e])).toBeNull(); await t.q(COMPLETE_SQL, [e, SHA, 99]); } finally { await t.end(); }
    expect([exportEvents(db, e).length, exportMails(db, e).length]).toEqual([evs, mails]);
  });
  it('an entity with no posted entries writes head null in the event and the mail', async () => {
    // POLY-209: bare keeps this fixture's chart as before 0060
    const made = await api('POST', '/api/v1/entities', { handle: x.w.owner.handle, body: { name: 'empty two', type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
    const e: string = made.body.id;
    const t = await appTx(db, x.w.owner.handle);
    try { expect(await t.fail(BEGIN_SQL, [e])).toBeNull(); await t.q(COMPLETE_SQL, [e, SHA, 10]); await t.commit(); } finally { await t.end(); }
    expect(exportEvents(db, e)[0]!.payload.head).toBeNull();
    expect(exportMails(db, e)[0]!.payload.head).toBeNull();
  });
});

describe('S17 / RV4 / pins: who may name what', () => {
  const rows = (s: string) => sql(s, db).rows.map((r) => r[0]!);
  it('the only function body in pg_proc holding the literal export.completed is app.complete_export  [red: another poly_govern definer can forge one]', () => {
    expect(rows(`SELECT n.nspname || '.' || p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.prosrc LIKE '%export.completed%' ORDER BY 1`)).toEqual(['app.complete_export']);
  });
  it('RV4: among poly_govern-owned functions only begin_export names entity_journal_counter or journal_chain', () => {
    expect(rows(`SELECT p.proname FROM pg_proc p WHERE pg_get_userbyid(p.proowner) = 'poly_govern' AND (p.prosrc ~ 'entity_journal_counter' OR p.prosrc ~ 'journal_chain') ORDER BY 1`)).toEqual(['begin_export']);
  });
  it('RV4: poly_govern holds SELECT on exactly the ruled columns of the two tables, and the two select policies target it', () => {
    const cols = (t: string) => rows(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = '${t}'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND has_column_privilege('poly_govern', a.attrelid, a.attnum, 'SELECT') ORDER BY 1`);
    expect(cols('public.entity_journal_counter')).toEqual(['entity_id', 'head_number']);
    expect(cols('public.journal_chain')).toEqual(['alg_version', 'entity_id', 'entry_hash', 'journal_number']);
    for (const t of ['entity_journal_counter', 'journal_chain']) expect(rows(`SELECT count(*) FROM pg_policies WHERE tablename = '${t}' AND cmd IN ('SELECT', 'ALL') AND 'poly_govern' = ANY (roles::text[])`)[0], t).not.toBe('0');
  });
  it('owners, definer mode and search_path: begin/complete poly_govern, recheck poly_verify, bump poly_journal, export_mail_actor poly_govern; all SECURITY DEFINER with search_path empty', () => {
    const cfg = (f: string) => rows(`SELECT coalesce(array_to_string(ARRAY(SELECT c FROM unnest(p.proconfig) c ORDER BY 1), ','), '') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = '${f}'`)[0]!;
    const verifyChainConfig = cfg('verify_chain'); // sorted, so the comparison is as a set
    const got = rows(`SELECT p.proname || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(ARRAY(SELECT c FROM unnest(p.proconfig) c ORDER BY 1), ','), '') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'app' AND p.proname IN ('begin_export', 'complete_export', 'recheck_export', 'bump_write_seq', 'export_mail_actor') ORDER BY 1`);
    expect(got).toEqual([
      'begin_export:poly_govern:true:search_path=""', 'bump_write_seq:poly_journal:true:search_path=""', 'complete_export:poly_govern:true:search_path=""',
      'export_mail_actor:poly_govern:true:search_path=""', 'recheck_export:poly_verify:true:' + verifyChainConfig,
    ]);
    // Addendum 4 A4.2: recheck_export's settings equal verify_chain's, as a set, read live; all the others keep search_path alone
    expect(verifyChainConfig.split(',').length, 'verify_chain carries more than search_path (the pin would be vacuous otherwise)').toBeGreaterThan(1);
  });
  it('EXECUTE: poly_app holds begin/complete/recheck; poly_worker alone holds export_mail_actor; no login role holds bump_write_seq; PUBLIC holds none', () => {
    const can = (role: string, f: string) => rows(`SELECT has_function_privilege('${role}', p.oid, 'EXECUTE')::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname = '${f}'`)[0] === 'true';
    for (const f of ['begin_export', 'complete_export', 'recheck_export']) expect(can('poly_app', f), `poly_app ${f}`).toBe(true);
    expect(can('poly_worker', 'export_mail_actor')).toBe(true);
    for (const r of ['poly_app', 'poly_auth', 'poly_migrator', 'poly_operator', 'poly_backup']) expect(can(r, 'export_mail_actor'), `${r} export_mail_actor`).toBe(false);
    for (const r of ['poly_app', 'poly_worker', 'poly_auth', 'poly_migrator', 'poly_operator', 'poly_backup']) expect(can(r, 'bump_write_seq'), `${r} bump_write_seq`).toBe(false);
    for (const r of ['poly_worker']) for (const f of ['begin_export', 'complete_export']) expect(can(r, f), `${r} ${f}`).toBe(false);
    expect(rows(`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app' AND p.proname IN ('begin_export', 'complete_export', 'recheck_export', 'bump_write_seq', 'export_mail_actor') AND has_function_privilege('public', p.oid, 'EXECUTE')`)[0]).toBe('0');
  });
  it('app.export_begun: only poly_govern holds any privilege on it (after app.step_up_pending)', () => {
    for (const r of ['poly_app', 'poly_worker', 'poly_auth', 'poly_journal', 'poly_verify', 'poly_purge'])
      expect(rows(`SELECT has_table_privilege('${r}', 'app.export_begun'::regclass, 'SELECT,INSERT,UPDATE,DELETE')::text`)[0], r).toBe('false');
  });
});

describe('Addendum F4 no login role touches the two tables', () => {
  const LOGINS = ['poly_app', 'poly_auth', 'poly_worker', 'poly_operator', 'poly_migrator', 'poly_backup']; // the six of sign-in-record.test.ts
  const RUNTIME = LOGINS.filter((r) => r !== 'poly_backup');
  it('no login role holds any privilege on app.entity_write_seq or app.export_begun  [red: SELECT granted on app.export_begun to poly_app]', () => {
    for (const t of ['app.entity_write_seq', 'app.export_begun']) {
      for (const r of LOGINS) for (const p of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])
        expect(sql(`SELECT has_table_privilege('${r}', '${t}'::regclass, '${p}')::text`, db).rows[0]![0], `${r} ${p} on ${t}`).toBe('false');
      for (const r of RUNTIME) expect(sql(`SELECT has_table_privilege('${r}', '${t}'::regclass, 'SELECT')::text`, db).rows[0]![0], `${r} SELECT on ${t}`).toBe('false');
    }
    // and the statements themselves are refused 42501 for poly_app and poly_worker
    for (const role of ['poly_app', 'poly_worker']) for (const t of ['app.entity_write_seq', 'app.export_begun']) {
      for (const s of [`SELECT * FROM ${t}`, `INSERT INTO ${t} SELECT * FROM ${t} WHERE false`, `UPDATE ${t} SET ${t === 'app.export_begun' ? 'xid' : 'seq'} = ${t === 'app.export_begun' ? 'xid' : 'seq'} WHERE false`, `DELETE FROM ${t} WHERE false`]) {
        const r = psql(s, db, { role });
        expect(r.ok, `${role}: ${s}`).toBe(false);
        expect(r.sqlstate, `${role}: ${s}: ${r.err}`).toBe('42501');
      }
    }
  });
});
