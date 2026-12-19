// POLY-192d: what the New account control relies on from POST /api/v1/entities/{id}/custodial-accounts, on a real database through the real hooks.
// security-conditions.md section 1 (R-41 = B, warn: the SERVER keeps accepting long digit runs) and section 2 conditions 2, 3, 4, 7.
// Every refusal asserts status AND exact body; each has a positive beside it. Titles end [red if: <wrong build>].
// Most of this passes today (the API is POLY-108's): these guard the API against a change made for the form (a server refusal added, a body widened).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/sql';
import { api, connect, disconnect, refused, refusal, signedIn } from './helpers/web-api';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const base = (e: string) => `/api/v1/entities/${e}/custodial-accounts`;
const good = (o: object = {}) => ({ name: 'Main', institution: 'Bank Y', accountType: 'checking', numberLast4: '1234', ...o });
const count = (sql: string) => Number(must(sql, db).rows[0]![0]);
const custodials = (e: string) => count(`SELECT count(*) FROM public.custodial_account WHERE entity_id = '${e}'`);
const post = (handle: string, e: string, body: unknown) => api('POST', base(e), { handle, body });
async function world() {
  const owner = signedIn(db);
  const viewer = signedIn(db);
  const outsider = signedIn(db);
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: `Trust ${owner.id.slice(0, 6)}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  const e: string = made.body.id;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${viewer.id}', 'viewer')`, db);
  return { e, owner, viewer, outsider };
}

describe('R-41 is B (warn): the server accepts a long digit run, as the form lets the owner confirm it', () => {
  // 6 digits are below the page's warning and 7 above it; the server treats them alike. Each field alone, then full-width digits (\p{Nd}).
  it.each([
    ['6 digits in the name', { name: 'Trust 201912' }],
    ['7 digits in the name', { name: 'Checking 1234567' }],
    ['7 digits in the institution', { institution: 'Bank 1234567' }],
    ['16 digits in the name', { name: '1234567890123456' }],
    ['7 full-width digits in the name', { name: 'Checking １２３４５６７' }],
    ['7 full-width digits in the institution', { institution: 'Bank １２３４５６７' }],
    ['7 digits split by a space (positive: only a run counts)', { name: 'Checking 1234 567' }],
  ])('%s is 201 and one row [red if: a server-side digit-run refusal is added, which Option B does not include]', async (_l, over) => {
    const w = await world();
    const r = await post(w.owner.handle, w.e, good(over));
    expect(r.status, r.text).toBe(201);
    expect(custodials(w.e)).toBe(1);
  });
});

describe('condition 4: the mask is refused, never cut', () => {
  it.each([
    ['a pasted 16-digit number', '1234567890123456'], ['3 characters', '123'], ['5 characters', '12345'], ['a dash', '12-3'],
    ['four full-width digits', '１２３４'], ['the empty string (the page must leave the field out)', ''],
  ])('%s is 400 {"code":"invalid"}, no row [red if: it is truncated to 4, trimmed into range, or stored]', async (_l, numberLast4) => {
    const w = await world();
    const r = await post(w.owner.handle, w.e, good({ numberLast4 }));
    expect(refusal(r)).toEqual(refused(400, 'invalid'));
    expect(custodials(w.e)).toBe(0);
  });
  it('four letters or digits, and an absent field, are accepted and stored in capitals / null (positive) [red if: the rule is tightened past the page]', async () => {
    const w = await world();
    const a = await post(w.owner.handle, w.e, good({ numberLast4: 'ab9z' }));
    const { numberLast4: _drop, ...noMask } = good();
    const b = await post(w.owner.handle, w.e, noMask);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(must(`SELECT number_mask FROM public.custodial_account WHERE id = '${a.body.id}'`, db).rows[0]![0]).toBe('AB9Z');
    expect(must(`SELECT number_mask IS NULL FROM public.custodial_account WHERE id = '${b.body.id}'`, db).rows[0]![0]).toBe('t');
  });
});

describe('condition 7: errors say nothing about other entities', () => {
  it('the four 404s (viewer, non-member, unknown entity, malformed id) are byte-identical, and the owner of the same body gets 201 (positive) [red if: any body differs]', async () => {
    const w = await world();
    const ghost = '00000000-0000-4000-8000-000000000001';
    const answers = [await post(w.viewer.handle, w.e, good()), await post(w.outsider.handle, w.e, good()), await post(w.owner.handle, ghost, good()), await post(w.owner.handle, 'not-a-uuid', good())];
    for (const a of answers) expect(refusal(a)).toEqual(refused(404, 'not_found'));
    expect(new Set(answers.map((a) => a.text)).size).toBe(1);
    expect(custodials(w.e)).toBe(0);
    expect((await post(w.owner.handle, w.e, good())).status).toBe(201);
  });
  it('a 400 is exactly {"code":"invalid"}: no field name, no echoed value [red if: the body names a field or repeats what was sent]', async () => {
    const w = await world();
    const r = await post(w.owner.handle, w.e, good({ name: 'EchoMe-77', numberLast4: 'toolong99' }));
    expect(r.status).toBe(400);
    expect(r.text).toBe('{"code":"invalid"}');
  });
});

describe('conditions 2 and 3: nothing new on the write side', () => {
  it('create stays chart-rules-edit: manager and owner allow, viewer deny, no step-up field on the row [red if: the matrix row changes]', () => {
    const m = JSON.parse(readFileSync(new URL('../../packages/tenancy/permission-matrix.json', import.meta.url), 'utf8'));
    const row = (m.rows ?? m.actions ?? m).find((r: { id: string }) => r.id === 'chart-rules-edit');
    expect(row.cells).toEqual({ viewer: 'deny', manager: 'allow', owner: 'allow' });
    expect(row.tables).toContain('public.custodial_account');
    expect(JSON.stringify(row)).not.toMatch(/step.?up|reauth|fresh/i);
  });
  it('createCustodialAccount\'s callers outside tests are the route and the connect window\'s create-and-map (POLY-221 C1) [red if: a form action or another module writes custodial accounts]', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const callers: string[] = [];
    const walk = (dir: string) => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.git', '.claude', '.svelte-kit', 'build', 'dist', 'temp', 'process', 'docs', 'tests'].includes(d.name)) continue;
        const p = join(dir, d.name);
        if (d.isDirectory()) walk(p);
        else if (/\.(ts|svelte|js)$/.test(d.name) && !/\.(test|spec)\.ts$/.test(d.name) && /\bcreateCustodialAccount\s*\(/.test(readFileSync(p, 'utf8'))) callers.push(relative(root, p));
      }
    };
    for (const top of ['apps', 'packages']) walk(join(root, top));
    // the definition is a "caller" of itself in this grep; the route is one use, and POLY-221 C1's createAndMapProviderAccount (feeds.ts, seceng-reviewed) the other
    expect(callers.sort()).toEqual(['apps/web/src/routes/api/v1/entities/[id]/custodial-accounts/+server.ts', 'packages/ledger/src/custodial.ts', 'packages/ledger/src/feeds.ts']);
  });
});
