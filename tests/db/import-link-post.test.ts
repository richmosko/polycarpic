// POLY-64c area (e), the POST half: POST /api/v1/entities/{id}/connections on a real database through the real hooks.
// Texts: arch-ruling.md 6 (body, 201 shape, 400, 403 step_up_required, 429 too_many), security-review.md RC1 and RC10 (503 link_unavailable,
// the recipient key), security-conditions.md K11, K15, K21-K24, "Wrong builds" 8, 9, 13. Titles end [red if: <wrong build>].
// ASSUMPTION (the one seam the rulings leave to the builder): web reads CREDENTIAL_PUBLIC_KEY_FILE from the environment through
// @poly/config when its modules load, so each key state here sets the variable and loads a fresh copy of the web-api helper (vi.resetModules).
// RC12 (security-review.md): the order is 400, 429, 403 step_up_required, 404 not_found (viewer, non-member, unknown or non-uuid entity), 503.
// RC13: the policy's step-up check is app.recent_auth_ok(); withSession's marker kind is 'session'; W18: a fresh step-up must INSERT the row.
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated, dbEnv } from './helpers/api';
import { hashHex, sessionWithHandle } from './helpers/handle';
import { must } from './helpers/sql';
import { advisoryWaiters, keyRows, publishKeys } from './helpers/credential-keys';
import { tx } from './helpers/auth-tx';
import { refused, refusal } from './helpers/web-api';

type WebApi = typeof import('./helpers/web-api');
let db: string;
let cur: WebApi | undefined;
const tmp = mkdtempSync(join(tmpdir(), 'poly64-link-'));
let fileN = 0;
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64url');

// A fresh X25519 pair generated here (no key material in the repo): the private scalar and the public key.
async function genPair() {
  const kp = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
  return { scalar: pkcs8.slice(pkcs8.length - 32), publicKey: new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)) };
}
let PAIR: Awaited<ReturnType<typeof genPair>>;
let OTHER: Awaited<ReturnType<typeof genPair>>; // a pair the worker never published

/** Load a fresh web-api with CREDENTIAL_PUBLIC_KEY_FILE set to a file holding `line` (undefined: the variable is unset). */
async function webWith(line: string | undefined): Promise<WebApi> {
  if (cur) await cur.disconnect();
  if (line === undefined) delete process.env.CREDENTIAL_PUBLIC_KEY_FILE;
  else { const p = join(tmp, `key${fileN++}`); writeFileSync(p, line); process.env.CREDENTIAL_PUBLIC_KEY_FILE = p; }
  // Architect ruling (addendum 1 item 6): web reads its whole configuration through loadConfig('web'), and any throw there is an invalid key (503). So the
  // harness sets a full valid web environment, and asserts once that loadConfig('web') accepts it: a broken harness fails as itself, not as nine 503s.
  Object.assign(process.env, dbEnv('poly_app', db), { APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'http://localhost:5173' });
  vi.resetModules();
  const { loadConfig } = await import('../../packages/config/src/index.ts');
  expect(() => loadConfig('web', process.env), 'the harness environment is a valid web configuration').not.toThrow();
  cur = await import('./helpers/web-api');
  cur.connect(db);
  return cur;
}
const WEB_ENV = ['APP_ENV', 'TLS_MODE', 'PUBLIC_ORIGIN', 'DATABASE_HOST', 'DATABASE_PORT', 'DATABASE_NAME', 'DATABASE_USER', 'DATABASE_SSLMODE', 'DATABASE_PASSWORD_FILE'];
const GOOD_LINE = () => `k1 ${b64(PAIR.publicKey)}\n`;

// POLY-205: the worker's published set is what link checks the file's key against. Every case that changes it puts it back (published()).
const published = () => publishKeys(db, ['k1'], [Buffer.from(PAIR.publicKey)]);
beforeAll(async () => { db = cloneMigrated(); PAIR = await genPair(); OTHER = await genPair(); await published(); });
afterAll(async () => { await cur?.disconnect(); for (const k of ['CREDENTIAL_PUBLIC_KEY_FILE', ...WEB_ENV]) delete process.env[k]; });

const one = (sql: string) => must(sql, db).rows[0]![0]!;
const count = (sql: string) => Number(one(sql));
const base = (e: string) => `/api/v1/entities/${e}/connections`;
const rowsOf = (e: string) => JSON.stringify([
  count(`SELECT count(*) FROM public.provider_connection WHERE entity_id = '${e}'`),
  count(`SELECT count(*) FROM public.provider_account WHERE entity_id = '${e}'`),
  count(`SELECT count(*) FROM app.job_grant WHERE entity_id = '${e}'`),
  count(`SELECT count(*) FROM public.audit_event WHERE entity_id = '${e}' AND kind = 'connection.linked'`),
]);
const EMPTY = JSON.stringify([0, 0, 0, 0]);

async function world(w: WebApi) {
  const owner = w.signedIn(db);
  const manager = w.signedIn(db);
  const viewer = w.signedIn(db);
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await w.api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: `Trust ${owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  const e: string = made.body.id;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${manager.id}', 'manager'), ('${e}', '${viewer.id}', 'viewer')`, db);
  return { e, owner, manager, viewer };
}
const link = (w: WebApi, handle: string, e: string, body: unknown = { provider: 'fake' }) => w.api('POST', base(e), { handle, body });
/** The same user on a session that has passed no step-up. */
const unstamped = (userId: string): string => {
  const handle = sessionWithHandle(db, userId).handle;
  expect(one(`SELECT coalesce(s.recent_auth_at::text, '') FROM public.session s JOIN app.session_handle h ON h.session_id = s.id WHERE h.handle_hash = decode('${hashHex(handle)}', 'hex')`), 'the fixture session carries no stamp').toBe('');
  return handle;
};

describe('POST: a link with a valid recipient key', () => {
  it.each([['owner'], ['manager']] as const)('a %s links the fake source: 201, the ruled body, three accounts, the grant row, the audit event [red if: the status, a key of the body, a row or the audit differ]', async (who) => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    const r = await link(w, t[who].handle, t.e);
    expect(r.status, r.text).toBe(201);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys(r.body).sort()).toEqual(['accounts', 'connection']);
    expect(Object.keys(r.body.connection).sort()).toEqual(['historyDays', 'id', 'linkHealth', 'provider', 'sourceType']);
    expect(r.body.connection).toMatchObject({ provider: 'fake', linkHealth: 'ok' });
    expect(r.body.accounts).toHaveLength(3);
    for (const a of r.body.accounts) {
      expect(Object.keys(a).sort()).toEqual(['accountType', 'custodialAccountId', 'historyFrom', 'id', 'institutionName', 'name', 'numberMask', 'tracked']);
      expect(a, 'POLY-204: not tracked until the user chooses').toMatchObject({ tracked: false, custodialAccountId: null });
    }
    expect(rowsOf(t.e)).toBe(JSON.stringify([1, 3, 1, 1]));
    expect(one(`SELECT count(*) FILTER (WHERE tracked) FROM public.provider_account WHERE connection_id = '${r.body.connection.id}'`), 'POLY-204: the stored rows too').toBe('0');
    // RC1: the linker is the caller, taken by the database from the marker.
    expect(one(`SELECT linked_by_user_id FROM public.provider_connection WHERE id = '${r.body.connection.id}'`)).toBe(t[who].id);
    // the fake source stores no credential (CHECK), and the connection row's sealed columns are NULL
    expect(one(`SELECT enc IS NULL AND ciphertext IS NULL AND key_id IS NULL AND alg_version IS NULL FROM public.provider_connection WHERE id = '${r.body.connection.id}'`)).toBe('t');
  });
  // K11, K24: nothing secret reaches the body, and the grant row is what the design says.
  it('the body and the audit payload carry no grant, hash or sealed column; the grant row is sealed, hashed, entity- and connection-bound, for import_poll only [red if: any leaks or the row is wrong]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    const r = await link(w, t.manager.handle, t.e);
    expect(r.status, r.text).toBe(201);
    expect(r.text, 'positive control: the connection id is in the body').toContain(r.body.connection.id);
    expect(r.text).not.toMatch(/grant|hash|ciphertext|enc"|key_id|alg_version|linked_by|linkedBy/i);
    const g = must(`SELECT entity_id, jobs::text, octet_length(grant_hash), enc IS NOT NULL, ciphertext IS NOT NULL, key_id, alg_version, revoked_at IS NULL FROM app.job_grant WHERE connection_id = '${r.body.connection.id}'`, db).rows[0]!;
    expect(g).toEqual([t.e, '{import_poll}', '32', 't', 't', 'k1', '1', 't']);
    const payload = one(`SELECT payload::text FROM public.audit_event WHERE entity_id = '${t.e}' AND kind = 'connection.linked'`);
    expect(payload).not.toMatch(/grant|hash|ciphertext|\benc\b|key_id|alg_version/i);
    // seceng (second batch row 10, K11): exactly {connection_id, provider}, nothing sealed.
    expect(JSON.parse(payload), 'the audit payload is exactly {connection_id, provider}').toEqual({ connection_id: r.body.connection.id, provider: 'fake' });
  });
  // Wrong build 12 and RC10c: the stored grant opens through a grant opener built from the matching private key, and its hash matches.
  it('the stored sealed grant opens under the matching private key, as a job_grant, to 32 bytes whose sha256 is grant_hash; it does not open as a credential [red if: the seal purpose, key or hash differ]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    const r = await link(w, t.manager.handle, t.e);
    expect(r.status, r.text).toBe(201);
    const id = r.body.connection.id as string;
    const hex = (col: string) => one(`SELECT encode(${col}, 'hex') FROM app.job_grant WHERE connection_id = '${id}'`);
    const sealed = { enc: Buffer.from(hex('enc'), 'hex'), ciphertext: Buffer.from(hex('ciphertext'), 'hex'), key_id: 'k1', alg_version: 1 as const };
    const ring = join(tmp, `ring${fileN++}`);
    writeFileSync(ring, `k1 ${b64(PAIR.scalar)}\n`, { mode: 0o600 });
    const { createOpener } = await import('../../packages/secrets/src/open.ts');
    const binding = { connection_id: id, entity_id: t.e, provider: 'fake' };
    const asGrant = await createOpener({ ...binding, purpose: 'job_grant' }, ring);
    const digest = await asGrant.use(sealed, (g) => ({ len: g.length, sha: createHash('sha256').update(g).digest('hex') }));
    expect(digest.len).toBe(32);
    expect(digest.sha).toBe(hex('grant_hash'));
    const asCredential = await createOpener({ ...binding, purpose: 'credential' }, ring);
    await expect(asCredential.use(sealed, () => 1)).rejects.toMatchObject({ name: 'OpenFailed' });
  });
  it('every link mints its own grant: two links give two grants that differ [red if: a fixed or reused grant]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    const a = await link(w, t.manager.handle, t.e);
    const b = await link(w, t.manager.handle, t.e);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(count(`SELECT count(DISTINCT grant_hash) FROM app.job_grant WHERE entity_id = '${t.e}'`)).toBe(2);
  });
});

describe('POST: the body is strict and is checked before step-up', () => {
  const BAD: [string, unknown][] = [
    ['another provider', { provider: 'plaid' }], ['an extra key', { provider: 'fake', linkedBy: 'someone' }], ['an extra key that names a user', { provider: 'fake', linked_by_user_id: '00000000-0000-4000-8000-000000000001' }],
    ['no provider', {}], ['provider not a string', { provider: 1 }], ['an array', []], ['null', null], ['a string', 'fake'],
  ];
  it.each(BAD)('%s is 400 {"code":"invalid"} and writes nothing, even with a fresh step-up [red if: the body is lax]', async (_n, body) => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    const r = await link(w, t.manager.handle, t.e, body);
    expect(refusal(r)).toEqual(refused(400, 'invalid'));
    expect(r.text).toBe('{"code":"invalid"}');
    expect(rowsOf(t.e)).toBe(EMPTY);
  });
  it('a bad body with no step-up is still 400, not 403 (body first, then step-up)  [red if: the order is reversed]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    expect(refusal(await link(w, unstamped(t.manager.id), t.e, { provider: 'plaid' }))).toEqual(refused(400, 'invalid'));
  });
});

describe('POST: step-up (K22, wrong build 9)', () => {
  it('no fresh step-up is 403 step_up_required with no row written; the same user stamped links (201) [red if: the route does not ask, or asks after writing]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    expect(refusal(await link(w, unstamped(t.manager.id), t.e))).toEqual(refused(403, 'step_up_required'));
    expect(rowsOf(t.e)).toBe(EMPTY);
    expect((await link(w, t.manager.handle, t.e)).status).toBe(201);
    expect(rowsOf(t.e)).toBe(JSON.stringify([1, 3, 1, 1]));
  });
});

describe('RC12: who may link, and in what order', () => {
  const NF = refused(404, 'not_found');
  it('a viewer, a non-member, an unknown entity and a non-uuid id, with a fresh step-up, are 404 not_found and write nothing; the manager links (W18 positive: the row is inserted) [red if: a viewer links, or the status differs]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    const outsider = w.signedIn(db);
    for (const [who, handle, e] of [['viewer', t.viewer.handle, t.e], ['non-member', outsider.handle, t.e], ['unknown entity', t.manager.handle, '00000000-0000-4000-8000-0000000000ff'], ['non-uuid entity', t.manager.handle, 'not-a-uuid']] as const) {
      const r = await link(w, handle, e);
      expect(refusal(r), who).toEqual(NF);
      expect(r.text).toBe('{"code":"not_found"}');
    }
    expect(rowsOf(t.e)).toBe(EMPTY);
    const ok = await link(w, t.manager.handle, t.e);
    expect(ok.status, ok.text).toBe(201);
    expect(count(`SELECT count(*) FROM public.provider_connection WHERE entity_id = '${t.e}'`), 'W18: the fresh step-up inserted the row').toBe(1);
  });
  it('no fresh step-up is 403 step_up_required whatever the role, a viewer included, before the 404 [red if: the role is checked first]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    for (const who of [t.viewer, t.manager]) expect(refusal(await link(w, unstamped(who.id), t.e)), who.id).toEqual(refused(403, 'step_up_required'));
    expect(rowsOf(t.e)).toBe(EMPTY);
  });
  it('with the key unset EVERY signed-in caller gets 503, ahead of 404 and 403: a viewer, a non-member, an unknown entity, a non-uuid id, a stale step-up; the same callers with the key on get their own answers (POLY-205 §6.1: RC10c and A1 are reversed) [red if: the key is checked after the role or the step-up]', async () => {
    const w = await webWith(undefined);
    const t = await world(w);
    const outsider = w.signedIn(db);
    const OFF = refused(503, 'link_unavailable');
    for (const [who, handle, e] of [['viewer', t.viewer.handle, t.e], ['non-member', outsider.handle, t.e], ['unknown entity', t.manager.handle, '00000000-0000-4000-8000-0000000000ff'], ['non-uuid entity', t.manager.handle, 'not-a-uuid'], ['stale step-up', unstamped(t.manager.id), t.e], ['manager', t.manager.handle, t.e]] as const) {
      const r = await link(w, handle, e);
      expect(refusal(r), who).toEqual(OFF);
      expect(r.text, who).toBe('{"code":"link_unavailable"}');
    }
    expect(rowsOf(t.e)).toBe(EMPTY);
    const on = await webWith(GOOD_LINE());
    expect(refusal(await link(on, t.viewer.handle, t.e)), 'key on: a viewer is 404 again').toEqual(NF);
    expect(refusal(await link(on, unstamped(t.manager.id), t.e)), 'key on: a stale step-up is 403').toEqual(refused(403, 'step_up_required'));
  });
  it('the 429 comes before the 403: the eleventh request is 429 even from a session with no step-up [red if: step-up is checked before the limit]', async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 200));
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    for (let i = 0; i < 10; i++) expect((await link(w, t.manager.handle, t.e)).status, `request ${i + 1}`).toBe(201);
    expect(refusal(await link(w, unstamped(t.manager.id), t.e))).toEqual(refused(429, 'too_many'));
  });
});

describe('RC10c: the recipient key fails closed', () => {
  const STATES: [string, () => string | undefined][] = [
    ['unset', () => undefined],
    ['a malformed line', () => 'not a key line\n'],
    ['an upper-case key_id', () => `K1 ${b64(PAIR.publicKey)}\n`],
    ['a key of 42 characters', () => `k1 ${b64(PAIR.publicKey).slice(0, 42)}\n`],
    ['an all-zero key', () => `k1 ${'A'.repeat(43)}\n`],
  ];
  it.each(STATES)('%s: 503 {"code":"link_unavailable"}, and no connection, account, grant or audit row  [red if: the link writes anyway, or answers another status]', async (_n, line) => {
    const w = await webWith(line());
    const t = await world(w);
    const r = await link(w, t.manager.handle, t.e);
    expect(refusal(r)).toEqual(refused(503, 'link_unavailable'));
    expect(r.text).toBe('{"code":"link_unavailable"}');
    expect(rowsOf(t.e)).toBe(EMPTY);
  });
  // POLY-205 §6.1: body 400, fake-in-production 400, limit 429, then the key. A bad body is still 400 with the key off; a stale step-up is now 503.
  it('with the key unset a bad body is still 400, and a session with no step-up is 503, not 403 [red if: the key is checked before the body, or after the step-up]', async () => {
    const w = await webWith(undefined);
    const t = await world(w);
    expect(refusal(await link(w, t.manager.handle, t.e, { provider: 'plaid' }))).toEqual(refused(400, 'invalid'));
    expect(refusal(await link(w, unstamped(t.manager.id), t.e))).toEqual(refused(503, 'link_unavailable'));
    expect(refusal(await link(w, t.manager.handle, t.e))).toEqual(refused(503, 'link_unavailable'));
  });
  it('the map route does not read the key: with the key unset a mapping is 200  [red if: the map route needs the recipient]', async () => {
    const w = await webWith(undefined);
    const t = await world(w);
    const { seedAccount, seedConnection } = await import('./helpers/import');
    const c = seedConnection(db, t.e, t.manager.id);
    const pa = seedAccount(db, t.e, c, 'fake-1', 'Fake');
    const r = await w.api('PATCH', `/api/v1/entities/${t.e}/provider-accounts/${pa}`, { handle: t.manager.handle, body: { custodialAccountId: null } });
    expect(r.status, r.text).toBe(200);
  });
});

describe('K23: the limit', () => {
  it("ten links in a minute pass and the eleventh is 429 too_many before any write [red if: the 'link' action has no limit]", async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 200));
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    for (let i = 0; i < 10; i++) {
      const r = await link(w, t.manager.handle, t.e);
      expect(r.status, `request ${i + 1}: ${r.text}`).toBe(201);
    }
    const before = rowsOf(t.e);
    expect(refusal(await link(w, t.manager.handle, t.e))).toEqual(refused(429, 'too_many'));
    expect(rowsOf(t.e), 'the eleventh wrote nothing').toBe(before);
  });
});

// POLY-205 §5.2, §6.1, §6.2, §12; security-conditions.md KP14-KP18. The worker's published set decides what link accepts. Each 503 leaves zero rows in every table
// the link writes (connection, account, grant, audit). The published state is put back by published() after each case that moves it.
describe('POLY-205: link refuses a key the worker has not published', () => {
  const OFF = refused(503, 'link_unavailable');
  const noRows = (e: string) => {
    expect(rowsOf(e)).toBe(EMPTY);
    expect(count(`SELECT count(*) FROM app.job_grant WHERE entity_id = '${e}'`)).toBe(0);
  };
  it('FOREIGN KEY: a valid file key_id and bytes the worker never published ("k7", not in the table) is 503 {"code":"link_unavailable"}, zero rows; the published key links beside it [red if: web trusts the file alone]', async () => {
    expect(keyRows(db).map((r) => r.keyId), 'the fault fired: k7 is not published').not.toContain('k7');
    const w = await webWith(`k7 ${b64(OTHER.publicKey)}\n`);
    const t = await world(w);
    const r = await link(w, t.manager.handle, t.e);
    expect(refusal(r)).toEqual(OFF);
    expect(r.text).toBe('{"code":"link_unavailable"}');
    noRows(t.e);
    const ok = await webWith(GOOD_LINE());
    expect((await link(ok, t.manager.handle, t.e)).status).toBe(201);
  });
  it('MISMATCH: the file names a published key_id with other bytes: 503, zero rows [red if: web compares key_id only]', async () => {
    const w = await webWith(`k1 ${b64(OTHER.publicKey)}\n`);
    const t = await world(w);
    expect(keyRows(db).find((r) => r.keyId === 'k1')!.hex, 'the fault fired: the row holds the other bytes').not.toBe(Buffer.from(OTHER.publicKey).toString('hex'));
    expect(refusal(await link(w, t.manager.handle, t.e))).toEqual(OFF);
    noRows(t.e);
  });
  it('RETIRED: the file names a key the worker retired: 503, zero rows; republished, the same file links [red if: retired_at is not read]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    await publishKeys(db, [], []);
    try {
      expect(keyRows(db).every((r) => r.retired), 'the fault fired').toBe(true);
      expect(refusal(await link(w, t.manager.handle, t.e))).toEqual(OFF);
      noRows(t.e);
    } finally { await published(); }
    expect((await link(w, t.manager.handle, t.e)).status, 'KP18: the check is per request, no restart').toBe(201);
  });
  it('ORDER (ruling 6.1, M4): with a key the worker has not published, a STALE step-up is 503 not 403, for an unpublished, a mismatched and a retired key; with the key published the same stale step-up is 403 [red if: the step-up is asked before the key]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    expect(refusal(await link(w, unstamped(t.manager.id), t.e)), 'positive: key published, stale step-up is 403').toEqual(refused(403, 'step_up_required'));
    const mismatch = await webWith(`k1 ${b64(OTHER.publicKey)}\n`);
    expect(refusal(await link(mismatch, unstamped(t.manager.id), t.e)), 'mismatch').toEqual(OFF);
    const unpub = await webWith(`k7 ${b64(OTHER.publicKey)}\n`);
    expect(refusal(await link(unpub, unstamped(t.manager.id), t.e)), 'unpublished').toEqual(OFF);
    await publishKeys(db, [], []);
    try {
      expect(keyRows(db).every((r) => r.retired), 'the fault fired').toBe(true);
      expect(refusal(await link(w, unstamped(t.manager.id), t.e)), 'retired').toEqual(OFF);
    } finally { await published(); }
    noRows(t.e);
  });
  it('none in the file is 503 and zero rows [red if: none is read as a key]', async () => {
    const w = await webWith('none\n');
    const t = await world(w);
    expect(refusal(await link(w, t.manager.handle, t.e))).toEqual(OFF);
    noRows(t.e);
  });
  it('KP18: a key published AFTER web started turns link on with no restart, and a retirement turns it off again [red if: the check is cached]', async () => {
    const w = await webWith(`k5 ${b64(OTHER.publicKey)}\n`);
    const t = await world(w);
    expect(refusal(await link(w, t.manager.handle, t.e))).toEqual(OFF);
    await publishKeys(db, ['k1', 'k5'], [Buffer.from(PAIR.publicKey), Buffer.from(OTHER.publicKey)]);
    try {
      expect((await link(w, t.manager.handle, t.e)).status).toBe(201);
      await publishKeys(db, ['k1'], [Buffer.from(PAIR.publicKey)]);
      expect(refusal(await link(w, t.manager.handle, t.e))).toEqual(OFF);
    } finally { await published(); }
  });
  it('a published key gives 201 and the grant is sealed under it [red if: the published check refuses the good key]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    const r = await link(w, t.manager.handle, t.e);
    expect(r.status, r.text).toBe(201);
    expect(one(`SELECT key_id FROM app.job_grant WHERE connection_id = '${r.body.connection.id}'`)).toBe('k1');
  });
  it('an invalid uuid with a valid key: 403 with no step-up, then 404 with one (the route passes the parsed key down the invalid-id branch) [red if: the branch answers 503 or skips the step-up]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    expect(refusal(await link(w, unstamped(t.manager.id), 'not-a-uuid'))).toEqual(refused(403, 'step_up_required'));
    expect(refusal(await link(w, t.manager.handle, 'not-a-uuid'))).toEqual(refused(404, 'not_found'));
  });
  it('every 503 carries only the one body: no key state, key_id or byte, for each reason [red if: the reason leaks to the caller]', async () => {
    const states: [string, string | undefined][] = [['unset', undefined], ['none', 'none\n'], ['unpublished', `k7 ${b64(OTHER.publicKey)}\n`], ['mismatch', `k1 ${b64(OTHER.publicKey)}\n`]];
    for (const [n, line] of states) {
      const w = await webWith(line);
      const t = await world(w);
      const r = await link(w, t.manager.handle, t.e);
      expect(r.text, n).toBe('{"code":"link_unavailable"}');
    }
  });
  // A3 (ruling @ 225a0794 §6.1): a replace that commits between web's first keyState read and the mint passes the mint (key_id only) and the flag (no grant yet). The second
  // keyState, right after the mint in the same transaction, catches it. A superuser trigger on provider_connection parks the request at the INSERT on an advisory lock.
  it('A3: a replace committed between the first key check and the mint gives 503 and rolls back every row; the same request without the pause links [red if: there is no second key check after the mint]', async () => {
    const w = await webWith(GOOD_LINE());
    const t = await world(w);
    must(`CREATE FUNCTION public.qa_pause() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN PERFORM pg_advisory_xact_lock(20570); RETURN NEW; END $f$;
      GRANT EXECUTE ON FUNCTION public.qa_pause() TO PUBLIC;
      CREATE TRIGGER qa_pause BEFORE INSERT ON public.provider_connection FOR EACH ROW EXECUTE FUNCTION public.qa_pause();`, db);
    try {
      expect((await link(w, t.manager.handle, t.e)).status, 'control: with no one holding the lock the link goes through').toBe(201);
      const before = rowsOf(t.e);
      let res!: Awaited<ReturnType<typeof link>>;
      await tx(db, 'poly_app', async (q) => {
        await q('SELECT pg_advisory_xact_lock(20570)');
        const pending = link(w, t.manager.handle, t.e).then((r) => { res = r; });
        for (let i = 0; i < 100 && advisoryWaiters(db) === 0; i++) await new Promise((r) => setTimeout(r, 50));
        expect(advisoryWaiters(db), 'the fault fired: the request is parked at the connection INSERT, after its first key check').toBe(1);
        await publishKeys(db, ['k1'], [Buffer.from(OTHER.publicKey)]); // the replace commits now
        expect(keyRows(db)[0]!.hex).toBe(Buffer.from(OTHER.publicKey).toString('hex'));
        await q('ROLLBACK'); // releases the lock
        await pending;
      });
      expect(refusal(res)).toEqual(OFF);
      expect(rowsOf(t.e), 'every row of the parked link is rolled back').toBe(before);
    } finally {
      must(`DROP TRIGGER qa_pause ON public.provider_connection; DROP FUNCTION public.qa_pause()`, db);
      await published();
    }
  });
});
