// POLY-64 addendum 1 item 7 (arch-ruling.md @ d60deda9; security-review.md @ 286d8f71 "addendum 1, item 7"): the link and map routes answer a SERVER-side
// refusal with a logged 500, never `not_found`. Today both routes turn every 42501 and 23503 into 404 and log nothing.
// One fault test per route, each with its twins. The fault is a revoked grant, shown to be really gone before the request (so a pass cannot be a fault that never fired).
// The harness answers a thrown error through the real handleError (helpers/web-api.ts), as Kit does, and captures web's own log lines through the REAL logger (helpers/web-log.ts).
import { publishKey } from './helpers/credential-keys';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated, dbEnv } from './helpers/api';
import { must } from './helpers/sql';
import { seedAccount, seedConnection } from './helpers/import';
import { clearLog, grantsMinted, logLines, noteRandom, rawLog, webErrors, logStream } from './helpers/web-log';
import { refusal, refused } from './helpers/web-api';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});
// Records the grants the link route draws (32 random bytes), so the log can be searched for them; the real function still runs.
vi.mock('node:crypto', async (orig) => {
  const m = await orig<typeof import('node:crypto')>();
  const randomBytes = ((n: number, cb?: unknown) => { const b = m.randomBytes(n); if (cb === undefined) noteRandom(b); return b; }) as typeof m.randomBytes;
  return { ...m, randomBytes, default: { ...m, randomBytes } };
});

type WebApi = typeof import('./helpers/web-api');
let db: string;
let w: WebApi;
const tmp = mkdtempSync(join(tmpdir(), 'poly64-fault-'));
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64url');
const WEB_ENV = ['CREDENTIAL_PUBLIC_KEY_FILE', 'APP_ENV', 'TLS_MODE', 'PUBLIC_ORIGIN', 'DATABASE_HOST', 'DATABASE_PORT', 'DATABASE_NAME', 'DATABASE_USER', 'DATABASE_SSLMODE', 'DATABASE_PASSWORD_FILE'];

beforeAll(async () => {
  db = cloneMigrated();
  const kp = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const file = join(tmp, 'key');
  writeFileSync(file, `k1 ${b64(pub)}\n`);
  await publishKey(db, 'k1', pub); // POLY-205: link refuses a key the worker has not published, so the 500 path needs the key published
  Object.assign(process.env, dbEnv('poly_app', db), { APP_ENV: 'development', TLS_MODE: 'private-ca', PUBLIC_ORIGIN: 'http://localhost:5173', CREDENTIAL_PUBLIC_KEY_FILE: file });
  vi.resetModules();
  w = await import('./helpers/web-api');
  w.connect(db);
});
afterAll(async () => { await w?.disconnect(); for (const k of WEB_ENV) delete process.env[k]; });

const one = (sql: string) => must(sql, db).rows[0]![0]!;
const count = (sql: string) => Number(one(sql));
const NF = refused(404, 'not_found');

async function world() {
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
const rows = (e: string) => JSON.stringify([
  count(`SELECT count(*) FROM public.provider_connection WHERE entity_id = '${e}'`),
  count(`SELECT count(*) FROM public.provider_account WHERE entity_id = '${e}'`),
  count(`SELECT count(*) FROM app.job_grant WHERE entity_id = '${e}'`),
]);
/** item 7 amendment (security-review.md @ 3dd4959d): the thrown error has no code of its own and its cause carries the SQLSTATE, so the logged code is the logger's lift, not a top-level code. */
function expectLifted(line: Record<string, any>): void {
  const err = w.lastThrown() as (Error & { code?: unknown; cause?: unknown }) | undefined;
  expect(err, 'the route threw').toBeInstanceOf(Error);
  expect(err!.code, "the thrown error's own code is undefined").toBeUndefined();
  expect((err!.cause as { code?: unknown } | undefined)?.code, "its cause's code is 42501").toBe('42501');
  expect(line.err, 'err is exactly the lifted { type, code }').toEqual({ type: 'Error', code: '42501' });
  expect(line, 'no dropped key').not.toHaveProperty('dropped');
}
const EXPECTED_KEYS = ['err', 'event', 'level', 'outcome', 'route', 'service', 'status', 'ts'];

describe('the link route: a server-side refusal is a logged 500', () => {
  it('poly_authz loses INSERT on app.job_grant: a manager with a fresh step-up gets 500 and nothing is stored; one web.error line, {type, code} only, no grant in it; a viewer and an unknown entity stay 404 with no web.error [red if: any 42501 is a 404, or the 500 logs nothing]', async () => {
    const t = await world();
    const post = (handle: string, e: string) => w.api('POST', `/api/v1/entities/${e}/connections`, { handle, body: { provider: 'fake' } });
    expect(one(`SELECT has_table_privilege('poly_authz', 'app.job_grant', 'INSERT')`), 'before the fault the privilege is held').toBe('t');
    must(`REVOKE INSERT ON app.job_grant FROM poly_authz`, db);
    try {
      expect(one(`SELECT has_table_privilege('poly_authz', 'app.job_grant', 'INSERT')`), 'the fault fired: the privilege is really gone').toBe('f');
      clearLog();
      const r = await post(t.manager.handle, t.e);
      expect(r.status, r.text).toBe(500);
      expect(r.body).toEqual({ message: 'Internal Error' });
      expect(rows(t.e), 'nothing of the link is stored').toBe(JSON.stringify([0, 0, 0]));
      const errs = webErrors();
      expect(errs, 'exactly one web.error line').toHaveLength(1);
      const line = errs[0]!;
      expect(Object.keys(line).sort()).toEqual(EXPECTED_KEYS);
      expect(Object.keys(line.err).sort(), 'err is exactly {type, code}').toEqual(['code', 'type']);
      expectLifted(line);
      expect(line).toMatchObject({ outcome: 'error', status: 500, route: '/api/v1/entities/[id]/connections' });
      // The grant the route drew is not in the log, in any form; a planted copy is flagged, so the scan can fail (security-conditions.md wrong build 17).
      const drawn = grantsMinted();
      expect(drawn.length, 'the route drew a grant: the scan has something to look for').toBeGreaterThan(0);
      const forms = (g: Buffer) => [g.toString('hex'), g.toString('base64'), g.toString('base64url'), createHash('sha256').update(g).digest('hex'), createHash('sha256').update(g).digest('base64'), createHash('sha256').update(g).digest('base64url')];
      const leaks = (text: string) => drawn.flatMap(forms).filter((f) => text.includes(f));
      expect(leaks(`planted ${forms(drawn[0]!)[2]}`), 'positive control: a planted grant is seen').not.toEqual([]);
      expect(leaks(rawLog()), 'the log carries neither a grant nor its hash').toEqual([]);

      // twins: a viewer and an unknown entity are still 404, and print no web.error
      clearLog();
      expect(refusal(await post(t.viewer.handle, t.e)), 'viewer').toEqual(NF);
      expect(refusal(await post(t.manager.handle, '00000000-0000-4000-8000-0000000000ff')), 'unknown entity').toEqual(NF);
      expect(webErrors(), 'a caller-side refusal logs no web.error').toEqual([]);
    } finally {
      must(`GRANT INSERT ON app.job_grant TO poly_authz`, db);
    }
    expect(one(`SELECT has_table_privilege('poly_authz', 'app.job_grant', 'INSERT')`), 're-granted').toBe('t');
    clearLog();
    expect((await post(t.manager.handle, t.e)).status, 'positive: with the grant back the link succeeds').toBe(201);
    expect(logLines().filter((l) => l.level === 'error')).toEqual([]);
  });
});

describe('the map route: a server-side refusal is a logged 500', () => {
  it("POLY-220: poly_journal (the map definer's owner) loses UPDATE (custodial_account_id, tracked): a manager's map gets 500, one web.error line, the row unchanged; a viewer and another entity's custodial account stay 404 with no web.error [red if: any 42501 is a 404, or the 500 logs nothing]", async () => {
    const t = await world();
    const connection = seedConnection(db, t.e, t.manager.id);
    const pa = seedAccount(db, t.e, connection, 'fake-1', 'Fake Checking');
    const row = () => JSON.stringify(must(`SELECT coalesce(custodial_account_id::text, 'NULL'), tracked FROM public.provider_account WHERE id = '${pa}'`, db).rows[0]);
    const patch = (handle: string, body: unknown) => w.api('PATCH', `/api/v1/entities/${t.e}/provider-accounts/${pa}`, { handle, body });
    // POLY-209: bare keeps this fixture's chart as before 0060
    const e2 = (await w.api('POST', '/api/v1/entities', { handle: t.owner.handle, body: { name: `Other ${t.owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } })).body.id as string;
    const foreign = one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${e2}', 'Foreign', 'Bank Y', 'checking') RETURNING id`);
    const own = one(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${t.e}', 'Own', 'Bank Y', 'checking') RETURNING id`);
    const before = row();
    expect(one(`SELECT has_column_privilege('poly_journal', 'public.provider_account', 'tracked', 'UPDATE')`), 'before the fault the column privilege is held').toBe('t');
    must(`REVOKE UPDATE (custodial_account_id, tracked) ON public.provider_account FROM poly_journal`, db);
    try {
      expect(one(`SELECT has_column_privilege('poly_journal', 'public.provider_account', 'tracked', 'UPDATE')`), 'the fault fired: the column privilege is really gone').toBe('f');
      clearLog();
      const r = await patch(t.manager.handle, { custodialAccountId: own, feedStart: '2026-01-05' });
      expect(r.status, r.text).toBe(500);
      expect(r.body).toEqual({ message: 'Internal Error' });
      expect(row(), 'custodial_account_id and tracked are unchanged, and no range was written').toBe(before);
      const errs = webErrors();
      expect(errs, 'exactly one web.error line').toHaveLength(1);
      expect(Object.keys(errs[0]!).sort()).toEqual(EXPECTED_KEYS);
      expect(Object.keys(errs[0]!.err).sort()).toEqual(['code', 'type']);
      expectLifted(errs[0]!);
      expect(errs[0]).toMatchObject({ outcome: 'error', status: 500, route: '/api/v1/entities/[id]/provider-accounts/[pa]' });
    } finally {
      must(`GRANT UPDATE (custodial_account_id, tracked) ON public.provider_account TO poly_journal`, db);
    }
    expect(one(`SELECT has_column_privilege('poly_journal', 'public.provider_account', 'tracked', 'UPDATE')`), 're-granted').toBe('t');
    // The twins run with the grant held: a viewer's column privilege is checked before RLS, so under the fault a viewer would also get the 500 (a server fault, correctly).
    clearLog();
    expect(refusal(await patch(t.viewer.handle, { custodialAccountId: null })), 'viewer').toEqual(NF);
    expect(refusal(await patch(t.manager.handle, { custodialAccountId: foreign, feedStart: '2026-01-05' })), "another entity's custodial account").toEqual(NF);
    expect(webErrors(), 'caller-side refusals log no web.error (the capture is proven by the 500 line above)').toEqual([]);
    expect((await patch(t.manager.handle, { custodialAccountId: own, feedStart: '2026-01-05' })).status, 'positive: with the grant back the map succeeds').toBe(200);
  });
});
