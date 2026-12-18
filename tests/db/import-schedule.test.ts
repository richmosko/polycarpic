// POLY-204: the per-entity import schedule (entity_import_settings, GET/PUT /api/v1/entities/{id}/import-schedule), the provider allowance's database
// home (app.provider_sync_allowance), the job_schedule return shape, the batch index, and provider_account.tracked's new default.
// Source: process/cairn/reviews/POLY-204/ruling.md @ a7ce38417 §2 R3, R5, §3 (migration 0065, grants G1–G7, routes). Refusals assert code and text.
// Titles end [red if: <wrong build>]. Red today: migration 0065 and the routes do not exist.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LINKABLE_PROVIDERS, providerSyncAllowance } from '../../packages/import/src/adapters.ts';
import { harness, type WebApi, type World } from './helpers/connections';
import { sessionWithHandle } from './helpers/handle';
import { expectRefused, runAs } from './helpers/ledger';
import { expectRefusal, rowsAs, tryAs } from './helpers/locked';
import { must } from './helpers/sql';
import { refusal, refused } from './helpers/web-api';

const H = harness();
beforeAll(async () => { await H.init(); });
afterAll(async () => { await H.close(); });
const q = (sql: string) => must(sql, H.db).rows;
const one = (sql: string) => q(sql)[0]?.[0] ?? null;
const NF = refused(404, 'not_found');
const path = (e: string) => `/api/v1/entities/${e}/import-schedule`;
const get = (w: WebApi, handle: string, e: string) => w.api('GET', path(e), { handle });
const put = (w: WebApi, handle: string, e: string, body: unknown, raw?: string) => w.api('PUT', path(e), raw === undefined ? { handle, body } : { handle, raw });
const stored = (e: string) => one(`SELECT schedule FROM public.entity_import_settings WHERE entity_id = '${e}'`);
const audits = (e: string) => q(`SELECT payload::text FROM public.audit_event WHERE entity_id = '${e}' AND kind = 'import_schedule.changed' ORDER BY created_at, id`).map((r) => JSON.parse(r[0]!));

describe('migration 0065: catalog', () => {
  it('entity_import_settings has exactly entity_id uuid PK, schedule text NOT NULL, updated_at timestamptz NOT NULL default now(), RLS forced  [red if: a column differs, or RLS is not forced]', () => {
    expect(q(`SELECT column_name || ':' || data_type || ':' || is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'entity_import_settings' ORDER BY column_name`).map((r) => r[0]))
      .toEqual(['entity_id:uuid:NO', 'schedule:text:NO', 'updated_at:timestamp with time zone:NO']);
    expect(q(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'public.entity_import_settings'::regclass`)).toEqual([['t', 't']]);
    expect(one(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = 'public.entity_import_settings'::regclass AND i.indisprimary`)).toBe('entity_id');
  });

  it('the CHECK admits 6h, 12h, daily, off and refuses 2h, 1h, hourly and "" with 23514 on entity_import_settings  [red if: Every 2 hours or another floor is admitted]', async () => {
    const w = await H.web();
    const { e } = await H.world(w);
    for (const ok of ['6h', '12h', 'daily', 'off']) expect(runAs(H.db, null, `BEGIN; INSERT INTO public.entity_import_settings (entity_id, schedule) VALUES ('${e}', '${ok}'); ROLLBACK;`).ok, ok).toBe(true);
    for (const bad of ['2h', '1h', 'hourly', '']) {
      expectRefused(runAs(H.db, null, `INSERT INTO public.entity_import_settings (entity_id, schedule) VALUES ('${e}', '${bad}')`), '23514', /^new row for relation "entity_import_settings" violates check constraint "[a-z_]+"$/, bad);
    }
  });

  it('poly_app holds SELECT, INSERT, UPDATE and no DELETE or TRUNCATE on entity_import_settings  [red if: G4 is wider or narrower]', () => {
    const has = (p: string) => one(`SELECT has_table_privilege('poly_app', 'public.entity_import_settings', '${p}')`);
    expect(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].map(has)).toEqual(['t', 't', 't', 'f', 'f']);
    expect(one(`SELECT has_table_privilege('poly_worker', 'public.entity_import_settings', 'SELECT')`), 'the worker reads it only through job_schedule').toBe('f');
  });

  it('app.provider_sync_allowance(text): IMMUTABLE, owned by poly_authz, EXECUTE for no login role and not PUBLIC  [red if: a role can call it, or it is volatile]', () => {
    expect(q(`SELECT provolatile, pg_get_userbyid(proowner) FROM pg_proc WHERE oid = 'app.provider_sync_allowance(text)'::regprocedure`)).toEqual([['i', 'poly_authz']]);
    for (const r of ['poly_app', 'poly_worker', 'poly_auth', 'poly_operator', 'public']) expect(one(`SELECT has_function_privilege('${r}', 'app.provider_sync_allowance(text)', 'EXECUTE')`), r).toBe('f');
  });

  it('C5: the database allowance equals the TS registry for every linkable provider, and an unknown provider is (1, 86400)  [red if: the two drift, or an unknown provider is unbounded]', () => {
    for (const p of LINKABLE_PROVIDERS) {
      const want = providerSyncAllowance(p.id);
      expect(q(`SELECT per_day, min_gap_seconds FROM app.provider_sync_allowance('${p.id}')`), p.id).toEqual([[String(want.perDay), String(want.minGapSeconds)]]);
    }
    expect(q(`SELECT per_day, min_gap_seconds FROM app.provider_sync_allowance('plaid-not-yet')`)).toEqual([['1', '86400']]);
    expect(q(`SELECT per_day, min_gap_seconds FROM app.provider_sync_allowance(NULL)`), 'NULL never raises').toEqual([['1', '86400']]);
  });

  it('job_schedule(text) keeps its call text and EXECUTE for poly_worker only, and returns the five due facts  [red if: G7 is lost after the DROP, or a fact is missing]', () => {
    expect(one(`SELECT has_function_privilege('poly_worker', 'app.job_schedule(text)', 'EXECUTE')`)).toBe('t');
    expect(one(`SELECT has_function_privilege('poly_app', 'app.job_schedule(text)', 'EXECUTE')`)).toBe('f');
    const out = q(`SELECT unnest(proargnames) FROM pg_proc WHERE oid = 'app.job_schedule(text)'::regprocedure`).map((r) => r[0]);
    for (const c of ['schedule', 'last_run_at', 'allowance_run_at', 'sync_requested', 'first_import_pending']) expect(out, c).toContain(c);
  });

  it('import_batch has an index on (connection_id, started_at DESC)  [red if: the last-batch read scans]', () => {
    const defs = q(`SELECT pg_get_indexdef(indexrelid) FROM pg_index WHERE indrelid = 'public.import_batch'::regclass`).map((r) => r[0]!);
    expect(defs.some((d) => /\(connection_id, started_at DESC\)/.test(d)), defs.join('\n')).toBe(true);
  });
});

describe('POLY-204 scope 4: provider_account.tracked defaults to false', () => {
  it('the column default is false and NOT NULL stays  [red if: the default is still true]', () => {
    expect(q(`SELECT pg_get_expr(d.adbin, d.adrelid), a.attnotnull FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attrelid = 'public.provider_account'::regclass AND a.attname = 'tracked'`)).toEqual([['false', 't']]);
  });
  it('the migration changes the default only: no UPDATE of provider_account, so existing rows keep their value  [red if: the migration rewrites tracked on existing rows]', () => {
    const dir = new URL('../../packages/db/migrations/', import.meta.url);
    const file = readdirSync(dir).find((f) => f.startsWith('0065_'));
    expect(file, 'positive control: migration 0065 exists').toBeDefined();
    const src = readFileSync(new URL(file!, dir), 'utf8');
    expect(src).toMatch(/ALTER TABLE "?public"?\."?provider_account"? ALTER COLUMN "?tracked"? SET DEFAULT false/);
    expect(src).not.toMatch(/UPDATE\s+"?public"?\."?provider_account"?/i);
  });
});

describe('GET /import-schedule', () => {
  it('a manager with no row: 200 { schedule: "6h", isDefault: true }, no-store; after a PUT of 12h: { schedule: "12h", isDefault: false }  [red if: the default is a stored row, or isDefault is wrong]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const r = await get(w, t.manager.handle, t.e);
    expect(r.status, r.text).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.body).toEqual({ schedule: '6h', isDefault: true });
    expect(stored(t.e), 'C2: no row until a choice').toBeNull();
    expect((await put(w, t.manager.handle, t.e, { schedule: '12h' })).status).toBe(200);
    expect((await get(w, t.owner.handle, t.e)).body).toEqual({ schedule: '12h', isDefault: false });
  });
  it('a viewer, an outsider and a non-uuid entity: 404 not_found with one body  [red if: a viewer reads the schedule]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    const answers = [await get(w, t.viewer.handle, t.e), await get(w, t.outsider.handle, t.e), await get(w, t.owner.handle, 'not-a-uuid')];
    for (const a of answers) expect(refusal(a)).toEqual(NF);
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
  });
});

describe('PUT /import-schedule', () => {
  it.each(['6h', '12h', 'daily', 'off'] as const)('a manager sets %s: 200 { schedule }, the row holds it  [red if: a ruled choice is refused]', async (s) => {
    const w = await H.web();
    const t = await H.world(w);
    const r = await put(w, t.manager.handle, t.e, { schedule: s });
    expect(r.status, r.text).toBe(200);
    expect(r.body).toEqual({ schedule: s });
    expect(stored(t.e)).toBe(s);
  });
  it('no second-step check: an owner on a session with no step-up gets 200  [red if: the PUT asks for step_up_required]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    expect((await put(w, sessionWithHandle(H.db, t.owner.id).handle, t.e, { schedule: 'daily' })).status).toBe(200);
  });
  it('the strict body: 2h, hourly, "", null, a number, a missing key, an extra key and non-JSON are 400 invalid and nothing changes  [red if: the schema admits the passed-over 2h, or strips an extra key]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    expect((await put(w, t.manager.handle, t.e, { schedule: 'daily' })).status, 'positive control').toBe(200);
    const bodies: unknown[] = [{ schedule: '2h' }, { schedule: 'hourly' }, { schedule: '' }, { schedule: null }, { schedule: 6 }, {}, { schedule: '6h', extra: 1 }];
    for (const b of bodies) expect(refusal(await put(w, t.manager.handle, t.e, b)), JSON.stringify(b)).toEqual(refused(400, 'invalid'));
    expect(refusal(await put(w, t.manager.handle, t.e, undefined, '{not json'))).toEqual(refused(400, 'invalid'));
    expect(stored(t.e)).toBe('daily');
    expect(audits(t.e), 'one audit, the positive control only').toHaveLength(1);
  });
  it('a viewer and an outsider: 404 not_found before the body is read (a bad body answers 404 too); nothing written  [red if: the body is checked before standing]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    for (const who of [t.viewer, t.outsider]) {
      expect(refusal(await put(w, who.handle, t.e, { schedule: 'off' }))).toEqual(NF);
      expect(refusal(await put(w, who.handle, t.e, { schedule: '2h' }))).toEqual(NF);
    }
    expect(stored(t.e)).toBeNull();
  });
  it('ten PUTs in a minute are answered, the eleventh is 429 too_many, even for a viewer (limit first)  [red if: no limit, or standing first]', async () => {
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 15_000) await new Promise((r) => setTimeout(r, left + 200));
    const w = await H.web();
    const t = await H.world(w);
    for (let i = 0; i < 10; i++) expect((await put(w, t.viewer.handle, t.e, { schedule: 'off' })).status, `request ${i + 1}`).toBe(404);
    expect(refusal(await put(w, t.viewer.handle, t.e, { schedule: 'off' }))).toEqual(refused(429, 'too_many'));
  });
});

describe('R5: a schedule change writes import_schedule.changed by trigger', () => {
  it('first write { schedule: "12h", previous: null }, then { schedule: "off", previous: "12h" }; the same value again writes none  [red if: no audit, a wrong payload, or a no-op is audited]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    await put(w, t.manager.handle, t.e, { schedule: '12h' });
    await put(w, t.owner.handle, t.e, { schedule: 'off' });
    await put(w, t.owner.handle, t.e, { schedule: 'off' });
    expect(audits(t.e)).toEqual([{ schedule: '12h', previous: null }, { schedule: 'off', previous: '12h' }]);
  });
});

describe('RLS on entity_import_settings (G4)', () => {
  it('a viewer\'s direct INSERT is 42501 RLS on entity_import_settings; a manager\'s is admitted  [red if: the policy admits a viewer]', async () => {
    const w = await H.web();
    const t: World = await H.world(w);
    const ins = `INSERT INTO public.entity_import_settings (entity_id, schedule) VALUES ($1, 'off')`;
    await expectRefusal(tryAs(H.db, t.viewer.id, ins, [t.e]), { code: '42501', message: 'new row violates row-level security policy for table "entity_import_settings"' });
    const okd = await tryAs(H.db, t.manager.id, ins, [t.e]);
    expect(okd).toEqual({ at: 'none', refusal: null });
  });
  it('a viewer\'s direct UPDATE changes no row; the row is unchanged  [red if: the UPDATE policy admits a viewer]', async () => {
    const w = await H.web();
    const t = await H.world(w);
    expect((await put(w, t.manager.handle, t.e, { schedule: 'daily' })).status).toBe(200);
    const n = await rowsAs(H.db, t.viewer.id, `WITH u AS (UPDATE public.entity_import_settings SET schedule = 'off' WHERE entity_id = $1 RETURNING 1) SELECT count(*)::int AS n FROM u`, [t.e]);
    expect(n).toEqual([{ n: 0 }]);
    expect(stored(t.e)).toBe('daily');
  });
});
