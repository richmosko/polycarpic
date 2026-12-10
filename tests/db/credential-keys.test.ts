// POLY-205 thin slice (qa): the publish seam the backend builds against. Sources: ruling.md @ beb45d0a §5.1, §5.2, §5.4, §9;
// security-conditions.md KP9, KP10, KP11. The rest of the red set (replace, flag, restore, audit, mint, races) lands in later commits of this file.
// Every refusal asserts SQLSTATE and text, with a positive case beside it. The mint and its race with a retirement are in import-enter-job.test.ts (B1); the route in import-link-post.test.ts.
// Red today: migrations 0047/0048 do not exist, so app.credential_public_key and app.publish_credential_keys are missing (42P01, 42883).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers/pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asWorker, seedLinked } from './helpers/job';
import { importFixture, must, psql, type ImportFx } from './helpers/import';
import { company } from './helpers/locked';
import { tx } from './helpers/auth-tx';
import { codeOf, fails, msgOf } from './helpers/second-step';
import { fakePublic, fingerprint, keyRows, PUBLISH, publishKeys } from './helpers/credential-keys';

let f: ImportFx;
let db: string;
beforeAll(async () => { f = await importFixture(); db = f.db; });
afterAll(async () => { await f?.close(); });

describe('publish: the worker publishes its set through the definer', () => {
  it('a first publish inserts the rows and answers the counts; poly_app reads them [red if: the table or the definer is missing]', async () => {
    const a = fakePublic(); const b = fakePublic();
    const r = await publishKeys(db, ['k1', 'k2'], [a, b]);
    expect(r).toEqual({ published: 2, retired: 0, replaced: [], flagged: 0, restored: 0 });
    expect(keyRows(db)).toEqual([{ keyId: 'k1', hex: a.toString('hex'), retired: false }, { keyId: 'k2', hex: b.toString('hex'), retired: false }]);
    // the table web reads: poly_app SELECT on all four columns
    const seen = await tx(db, 'poly_app', async (q) => (await q('SELECT key_id, public_key, published_at, retired_at FROM app.credential_public_key ORDER BY key_id')).rows);
    expect(seen.map((x: any) => x.key_id)).toEqual(['k1', 'k2']);
    expect(Buffer.from(seen[0].public_key).equals(a)).toBe(true);
    expect(seen[0].published_at).toBeInstanceOf(Date);
    expect(seen[0].retired_at).toBeNull();
  });

  it('the empty set is valid and retires every key [red if: an empty publish is refused or retires nothing]', async () => {
    const r = await publishKeys(db, [], []);
    expect(r.published).toBe(0);
    expect(r.retired).toBe(2);
    expect(keyRows(db).every((k) => k.retired)).toBe(true);
  });
});

describe('publish: refusals, each with SQLSTATE and text, each changing nothing', () => {
  const before = () => JSON.stringify(keyRows(db));
  const k = () => fakePublic();
  const cases: [string, () => [unknown, unknown]][] = [
    ['NULL ids', () => [null, [k()]]],
    ['NULL keys', () => [['k1'], null]],
    ['lengths differ', () => [['k1', 'k2'], [k()]]],
    ['more than 64 entries', () => [Array.from({ length: 65 }, (_, i) => `k${i}`), Array.from({ length: 65 }, k)]],
    ['id off the grammar (upper case)', () => [['K1'], [k()]]],
    ['id off the grammar (leading dash)', () => [['-k1'], [k()]]],
    ['id off the grammar (33 chars)', () => [['k'.repeat(33)], [k()]]],
    ['repeated id', () => [['k1', 'k1'], [k(), k()]]],
    ['key of 31 bytes', () => [['k1'], [Buffer.alloc(31, 7)]]],
    ['key of 33 bytes', () => [['k1'], [Buffer.alloc(33, 7)]]],
    ['all-zero key', () => [['k1'], [Buffer.alloc(32)]]],
  ];
  it.each(cases)('%s: 22023 "credential key publish refused", no row changes [red if: the shape check is missing or writes first]', async (_n, mk) => {
    const snap = before();
    const [ids, keys] = mk();
    const x = await fails(asWorker(db, (q) => q(PUBLISH, [ids, keys])));
    expect(x, 'refused').not.toBeNull();
    expect(codeOf(x)).toBe('22023');
    expect(msgOf(x)).toBe('credential key publish refused');
    expect(before()).toBe(snap);
  });
  it('64 entries is the ceiling and is accepted [positive case for the 65 refusal]', async () => {
    const ids = Array.from({ length: 64 }, (_, i) => `m${i}`);
    const r = await publishKeys(db, ids, ids.map(k));
    expect(r.published).toBe(64);
    await publishKeys(db, [], []);
  });
  it('any other call text: 42501 "an identity definer must be called on its own" [red if: the current_query check is missing]', async () => {
    const x = await fails(asWorker(db, (q) => q('SELECT published FROM app.publish_credential_keys($1, $2)', [['k1'], [fakePublic()]])));
    expect(codeOf(x)).toBe('42501');
    expect(msgOf(x)).toBe('an identity definer must be called on its own');
  });
});

describe('grants: who may reach the table and the definer', () => {
  it('poly_app reads the table and writes nothing: INSERT, UPDATE and DELETE are refused 42501, and it may not call the definer [red if: poly_app holds more than SELECT]', async () => {
    for (const sql of [
      `INSERT INTO app.credential_public_key (key_id, public_key) VALUES ('kx', '\\x${'11'.repeat(32)}')`,
      `UPDATE app.credential_public_key SET retired_at = now()`,
      `DELETE FROM app.credential_public_key`,
    ]) {
      const x = await fails(tx(db, 'poly_app', (q) => q(sql)));
      expect(codeOf(x), sql).toBe('42501');
    }
    const y = await fails(tx(db, 'poly_app', (q) => q(PUBLISH, [['k1'], [fakePublic()]])));
    expect(codeOf(y)).toBe('42501');
  });
  it('poly_worker: SELECT on the table is refused 42501, it holds nothing [red if: poly_worker is granted SELECT]', async () => {
    const x = await fails(asWorker(db, (q) => q('SELECT key_id FROM app.credential_public_key')));
    expect(codeOf(x)).toBe('42501');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// POLY-205 §5.2, §9; security-conditions.md KP9-KP15; ruling @ 225a0794. Each describe below owns its own fixture, so a flagged connection of one never reaches another.

const KU = 'key_unavailable';
const health = (d: string, c: string) => must(`SELECT link_health FROM public.provider_connection WHERE id = '${c}'`, d).rows[0]![0]!;
const polled = (d: string) => must(`SELECT connection_id::text FROM app.job_targets('import_poll')`, d).rows.map((r) => r[0]!);
const unlinkOf = (d: string, c: string) => { must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${c}'`, d); must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${c}'`, d); };

describe('replace: the same key_id with other bytes updates the row, is reported, and is audited exactly once', () => {
  let g: ImportFx; let d: string;
  beforeAll(async () => { g = await importFixture(); d = g.db; });
  afterAll(async () => { await g?.close(); });
  const events = () => must(`SELECT actor, entity_id IS NULL, actor_user_id IS NULL, payload::text FROM public.audit_event WHERE kind = 'credential_key.replaced' ORDER BY created_at, id`, d).rows;

  it('replace: the row holds the new bytes, published_at moves, retired_at clears, the key_id is in `replaced`; one event, actor worker, no entity or user, payload keys exactly key_id, old_fingerprint, new_fingerprint, each fingerprint the first 16 hex of sha256 of the raw key [red if: no event, two events, other keys, or a wrong fingerprint]', async () => {
    const a = fakePublic(); const b = fakePublic();
    await publishKeys(d, ['k1'], [a]);
    const t0 = must(`SELECT published_at::text FROM app.credential_public_key WHERE key_id = 'k1'`, d).rows[0]![0]!;
    expect(events(), 'the first publish is no replace').toEqual([]);
    const r = await publishKeys(d, ['k1'], [b]);
    expect(r.replaced).toEqual(['k1']);
    expect(keyRows(d)).toEqual([{ keyId: 'k1', hex: b.toString('hex'), retired: false }]);
    expect(must(`SELECT published_at::text FROM app.credential_public_key WHERE key_id = 'k1'`, d).rows[0]![0]).not.toBe(t0);
    const ev = events();
    expect(ev).toHaveLength(1);
    const [actor, noEntity, noUser, payload] = ev[0]!;
    expect([actor, noEntity, noUser]).toEqual(['worker', 't', 't']);
    const p = JSON.parse(payload!) as Record<string, string>;
    expect(Object.keys(p).sort()).toEqual(['key_id', 'new_fingerprint', 'old_fingerprint']);
    expect(p).toEqual({ key_id: 'k1', old_fingerprint: fingerprint(a), new_fingerprint: fingerprint(b) });
    expect(p.old_fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });
  it('the payload never carries a key: a planted key\'s base64url and hex are absent from every event, and the same search finds them in a string that holds them (positive control) [red if: the event embeds the key]', async () => {
    const a = fakePublic(); const b = fakePublic();
    await publishKeys(d, ['k2'], [a]);
    await publishKeys(d, ['k2'], [b]);
    const all = events().map((e) => e[3]).join('\n');
    for (const k of [a, b]) for (const form of [k.toString('base64url'), k.toString('hex'), k.toString('base64')]) {
      expect(`planted ${form} here`, 'positive control').toContain(form);
      expect(all).not.toContain(form);
    }
  });
  it('republishing the same bytes writes no event and replaces nothing; the empty publish and a return are no replace either [red if: the trigger fires on a no-op update]', async () => {
    const before = events().length;
    const k = keyRows(d).find((x) => x.keyId === 'k2')!;
    const r = await publishKeys(d, ['k2'], [Buffer.from(k.hex, 'hex')]);
    expect(r.replaced).toEqual([]);
    await publishKeys(d, [], []);
    await publishKeys(d, ['k2'], [Buffer.from(k.hex, 'hex')]);
    expect(events()).toHaveLength(before);
  });
  it('the trigger is ENABLE ALWAYS (tgenabled A) and the event is still written under session_replication_role = replica [red if: the trigger is ENABLE or ENABLE REPLICA only]', () => {
    expect(must(`SELECT t.tgenabled FROM pg_trigger t WHERE t.tgrelid = 'app.credential_public_key'::regclass AND NOT t.tgisinternal`, d).rows, 'both triggers (replace audit, no-truncate) are ENABLE ALWAYS').toEqual([['A'], ['A']]);
    const before = events().length;
    const r = psql(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE app.credential_public_key SET public_key = decode(repeat('ab', 32), 'hex') WHERE key_id = 'k2'; COMMIT;`, d);
    expect(r.ok, r.err).toBe(true);
    expect(events()).toHaveLength(before + 1);
  });
});

describe('flag and restore: a retired or replaced key flags the live connections of every entity; a returning key restores them', () => {
  let g: ImportFx; let d: string;
  let E1: string; let E2: string; let U1: string; let U2: string;
  const A = fakePublic(); const B = fakePublic(); const C = fakePublic();
  beforeAll(async () => {
    g = await importFixture(); d = g.db;
    ({ entity: E1, owner: U1 } = await company(d));
    ({ entity: E2, owner: U2 } = await company(d));
  });
  afterAll(async () => { await g?.close(); });

  it('KP12: retiring k1 flags a linked connection with a live k1 grant in EACH of two entities (flagged = 2, link_health key_unavailable) and touches a revoked grant, an unlinked connection and a k2 grant not at all; job_targets then omits the flagged two [red if: the flag is missing, runs under RLS and reads zero rows, or reaches too far]', async () => {
    await publishKeys(d, ['k1', 'k2'], [A, B]);
    const c1 = seedLinked(d, E1, U1).conn;
    const c2 = seedLinked(d, E2, U2).conn;
    const revoked = seedLinked(d, E1, U1, { revoked: true }).conn;
    const unlinked = seedLinked(d, E1, U1).conn; unlinkOf(d, unlinked);
    const other = seedLinked(d, E1, U1, { keyId: 'k2' }).conn;
    const all = [c1, c2, revoked, unlinked, other];
    expect(all.map((c) => health(d, c)), 'the fault fired: all five start ok').toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(polled(d)).toEqual(expect.arrayContaining([c1, c2]));
    const r = await publishKeys(d, ['k2'], [B]);
    expect(r.retired).toBe(1);
    expect(r.flagged).toBe(2);
    expect(all.map((c) => health(d, c))).toEqual([KU, KU, 'ok', 'ok', 'ok']);
    expect(polled(d)).not.toContain(c1);
    expect(polled(d)).not.toContain(c2);
    expect(polled(d)).toContain(other);
    // restore: the same bytes come back, so un-retiring k1 restores exactly the two
    const back = await publishKeys(d, ['k1', 'k2'], [A, B]);
    expect(back.restored).toBe(2);
    expect(back.flagged).toBe(0);
    expect(all.map((c) => health(d, c))).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(polled(d)).toEqual(expect.arrayContaining([c1, c2]));
  });
  it('a replace flags the connections on that key_id and never restores them: the old bytes coming back is another replace [red if: a replace restores, or does not flag]', async () => {
    await publishKeys(d, ['k1', 'k3'], [A, B]); // k3 is this case's own key_id, so no other case's live grant is flagged with it
    const c = seedLinked(d, E1, U1, { keyId: 'k3' }).conn;
    const r = await publishKeys(d, ['k1', 'k3'], [A, C]);
    expect(r.replaced).toEqual(['k3']);
    expect(r.flagged).toBe(1);
    expect(health(d, c)).toBe(KU);
    const again = await publishKeys(d, ['k1', 'k3'], [A, B]);
    expect(again.replaced).toEqual(['k3']);
    expect(again.restored).toBe(0);
    expect(health(d, c), 'still flagged: its grant was sealed to bytes that are no longer published').toBe(KU);
  });
  it('a connection already flagged is not counted again, and the empty set flags every live grant [red if: flagged counts a connection twice]', async () => {
    await publishKeys(d, ['k1'], [A]);
    const live = seedLinked(d, E2, U2).conn;
    const first = await publishKeys(d, [], []);
    expect(first.flagged).toBeGreaterThanOrEqual(1);
    expect(health(d, live)).toBe(KU);
    const second = await publishKeys(d, [], []);
    expect(second.flagged).toBe(0);
  });
  it('the link_health CHECK accepts key_unavailable and still refuses an unknown value, with its own constraint name [red if: the CHECK was not widened, or was dropped]', () => {
    const c = seedLinked(d, E1, U1).conn;
    expect(psql(`UPDATE public.provider_connection SET link_health = 'key_unavailable' WHERE id = '${c}'`, d).ok).toBe(true);
    const bad = psql(`UPDATE public.provider_connection SET link_health = 'bogus' WHERE id = '${c}'`, d);
    expect(bad.ok).toBe(false);
    expect(bad.sqlstate).toBe('23514');
    expect(bad.err).toContain('provider_connection_link_health_check');
  });
  it('B2 (seceng): replace X to Y, retire, return Y leaves the connection whose grant was sealed to X flagged (restored 0); a grant minted after the replace is restored on return; insert, retire, return still restores [red if: step 6 restores by key_id alone, or a replace stamps published_at with now()]', async () => {
    const X = fakePublic(); const Y = fakePublic();
    await publishKeys(d, ['k4'], [X]);
    const old = seedLinked(d, E1, U1, { keyId: 'k4' }).conn;
    const replaced = await publishKeys(d, ['k4'], [Y]);
    expect(replaced.replaced).toEqual(['k4']);
    expect(health(d, old), 'the fault fired: the replace flagged it').toBe(KU);
    const fresh = seedLinked(d, E2, U2, { keyId: 'k4' }).conn; // minted after the replace: sealed to Y
    expect(health(d, fresh)).toBe('ok');
    const gone = await publishKeys(d, [], []); // retire k4
    expect(gone.retired).toBeGreaterThanOrEqual(1);
    expect(health(d, fresh), 'the fault fired: the retire flagged the fresh one').toBe(KU);
    const back = await publishKeys(d, ['k4'], [Y]); // return, the same bytes
    expect(back.replaced).toEqual([]);
    expect(health(d, old), 'sealed to X, never restored however the key returns').toBe(KU);
    expect(health(d, fresh), 'sealed to Y after the replace: restored').toBe('ok');
    expect(back.restored).toBe(1);
  });
});

describe('KP9, KP11: the definer and the table, as the catalog says', () => {
  let g: ImportFx; let d: string;
  beforeAll(async () => { g = await importFixture(); d = g.db; });
  afterAll(async () => { await g?.close(); });
  const PUB = 'app.publish_credential_keys(text[],bytea[])';
  const holders = (fn: string) => must(`SELECT r.rolname FROM pg_roles r WHERE NOT r.rolsuper AND has_function_privilege(r.oid, '${fn}'::regprocedure, 'EXECUTE') ORDER BY 1`, d).rows.map((x) => x[0]);

  it('B2 (seceng condition, M12b): the replace sets published_at from pg_catalog.clock_timestamp(), and no statement in the definer sets it from now() or transaction_timestamp() [red if: the replace stamps the transaction start, so a grant minted while the replace waited counts as newer]', () => {
    // psql returns one row per line, so the source is read as lines and the comment lines dropped here
    const src = must(`SELECT prosrc FROM pg_proc WHERE oid = '${PUB}'::regprocedure`, d).rows.map((r) => String(r[0])).filter((l) => !/^\s*--/.test(l)).join('\n');
    expect(src, 'the fault can fire: the statement exists').toMatch(/SET public_key = i\.pk, published_at = pg_catalog\.clock_timestamp\(\)/);
    const sets = [...src.matchAll(/published_at\s*=\s*([^,\n]+)/g)].map((m) => m[1]!.trim());
    expect(sets.length).toBeGreaterThan(0);
    for (const v of sets) expect(v, `published_at = ${v}`).toMatch(/^pg_catalog\.clock_timestamp\(\)/);
    expect(src).not.toMatch(/published_at\s*=\s*(pg_catalog\.)?(now|transaction_timestamp)\(\)/);
  });
  it('publish: owner poly_authz, SECURITY DEFINER, VOLATILE, search_path "", EXECUTE for poly_authz (owner) and poly_worker only, not PUBLIC [red if: any other holder, an invoker function, or a wrong path]', () => {
    expect(must(`SELECT pg_get_userbyid(proowner), prosecdef, provolatile, (proconfig = ARRAY['search_path=""'])::text FROM pg_proc WHERE oid = '${PUB}'::regprocedure`, d).rows).toEqual([['poly_authz', 't', 'v', 'true']]);
    expect(holders(PUB)).toEqual(['poly_authz', 'poly_worker']);
    expect(must(`SELECT has_function_privilege('public', '${PUB}'::regprocedure, 'EXECUTE')`, d).rows).toEqual([['f']]);
  });
  it('the replace-audit trigger function: owner poly_govern, SECURITY DEFINER, search_path "", EXECUTE for its owner alone (poly_owner lost it after the migration) [red if: poly_owner or PUBLIC keep EXECUTE]', () => {
    const fn = 'app.audit_credential_key_replaced()';
    expect(must(`SELECT pg_get_userbyid(proowner), prosecdef, (proconfig = ARRAY['search_path=""'])::text FROM pg_proc WHERE oid = '${fn}'::regprocedure`, d).rows).toEqual([['poly_govern', 't', 'true']]);
    expect(holders(fn)).toEqual(['poly_govern']);
  });
  it('the table, role by role: poly_app SELECT only; poly_authz SELECT, INSERT and UPDATE of public_key, published_at, retired_at only (not key_id), no DELETE or TRUNCATE; poly_worker, poly_govern, poly_auth, poly_operator and PUBLIC nothing [red if: any other privilege]', () => {
    const t = 'app.credential_public_key';
    const priv = (role: string, p: string) => must(`SELECT has_table_privilege('${role}', '${t}', '${p}')`, d).rows[0]![0] === 't';
    const ALL = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
    const have = (role: string) => ALL.filter((p) => priv(role, p));
    expect(have('poly_app')).toEqual(['SELECT']);
    for (const role of ['poly_worker', 'poly_govern', 'poly_auth', 'poly_operator', 'public']) expect(have(role), role).toEqual([]);
    const col = (role: string, c: string, p: string) => must(`SELECT has_column_privilege('${role}', '${t}', '${c}', '${p}')`, d).rows[0]![0] === 't';
    expect(have('poly_authz').filter((p) => p !== 'UPDATE')).toEqual(['SELECT', 'INSERT']);
    expect(['key_id', 'public_key', 'published_at', 'retired_at'].filter((c) => col('poly_authz', c, 'UPDATE'))).toEqual(['public_key', 'published_at', 'retired_at']);
    expect(['key_id', 'public_key', 'published_at', 'retired_at'].filter((c) => col('poly_app', c, 'SELECT'))).toEqual(['key_id', 'public_key', 'published_at', 'retired_at']);
  });
  it('poly_authz gains UPDATE (link_health) on provider_connection: its UPDATE columns are exactly the six of 0046 plus link_health, and no identity column [red if: the grant is table-wide, or another column is added]', () => {
    const cols = must(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid = 'public.provider_connection'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege('poly_authz', 'public.provider_connection', a.attname, 'UPDATE') ORDER BY a.attname COLLATE "C"`, d).rows.map((r) => r[0]);
    const m046 = readFileSync(join(ROOT, 'packages', 'db', 'migrations', '0046_connection_unlink_rules.sql'), 'utf8');
    const held = /GRANT UPDATE \(([^)]*)\) ON public\.provider_connection TO poly_authz/.exec(m046)![1]!.split(',').map((c) => c.trim());
    expect(cols).toEqual([...held, 'link_health'].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))); // a later extra grant fails here
  });
  it('KP11, seceng-205, ruling 7203c5e1: the guard trigger is present (tgenabled A) before the call; TRUNCATE by the owner, and again under session_replication_role = replica, is refused 42501 "TRUNCATE on credential_public_key is not permitted", and the rows stay; a normal publish still works beside it [red if: 0048 adds no BEFORE TRUNCATE trigger, or it is not ENABLE ALWAYS]', async () => {
    await publishKeys(d, ['k1'], [fakePublic()]);
    expect(must(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'app.credential_public_key'::regclass AND NOT tgisinternal AND tgtype & 32 = 32`, d).rows, 'the fault can fire: the trigger exists first').toEqual([['credential_public_key_91_no_truncate', 'A']]);
    const before = JSON.stringify(keyRows(d));
    expect(before).not.toBe('[]');
    for (const sql of ['TRUNCATE app.credential_public_key', 'BEGIN; SET LOCAL session_replication_role = replica; TRUNCATE app.credential_public_key; COMMIT;']) {
      const r = psql(sql, d);
      expect(r.ok, sql).toBe(false);
      expect(r.sqlstate, sql).toBe('42501');
      expect(r.err, sql).toContain('TRUNCATE on credential_public_key is not permitted');
      expect(JSON.stringify(keyRows(d)), sql).toBe(before);
    }
    const again = await publishKeys(d, ['k1'], [Buffer.from(keyRows(d)[0]!.hex, 'hex')]);
    expect(again.published).toBe(1);
  });
  it('the table has no RLS (a FORCE RLS table would read empty to its owner) and no policy [red if: RLS was enabled]', () => {
    expect(must(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'app.credential_public_key'::regclass`, d).rows).toEqual([['f', 'f']]);
    expect(must(`SELECT count(*) FROM pg_policies WHERE schemaname = 'app' AND tablename = 'credential_public_key'`, d).rows).toEqual([['0']]);
  });
  it('the columns and CHECKs: four columns, key_id grammar, a 32-byte key, published_at defaulted [red if: a constraint is missing]', () => {
    expect(must(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'app' AND table_name = 'credential_public_key' ORDER BY ordinal_position`, d).rows)
      .toEqual([['key_id', 'text', 'NO'], ['public_key', 'bytea', 'NO'], ['published_at', 'timestamp with time zone', 'NO'], ['retired_at', 'timestamp with time zone', 'YES']]);
    const ins = (id: string, hex: string) => psql(`INSERT INTO app.credential_public_key (key_id, public_key) VALUES ('${id}', decode('${hex}', 'hex'))`, d);
    expect(ins('ok-1', '11'.repeat(32)).ok).toBe(true);
    for (const [id, hex] of [['K1', '11'.repeat(32)], ['-x', '11'.repeat(32)], ['k'.repeat(33), '11'.repeat(32)], ['short', '11'.repeat(31)], ['long', '11'.repeat(33)]] as const) {
      const r = ins(id, hex);
      expect(r.ok, `${id}/${hex.length}`).toBe(false);
      expect(r.sqlstate, id).toBe('23514');
    }
    expect(must(`SELECT published_at IS NOT NULL FROM app.credential_public_key WHERE key_id = 'ok-1'`, d).rows).toEqual([['t']]);
  });
});

