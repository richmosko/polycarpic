// POLY-166: the lock through the built web app (apps/web/build, spawned as main.ts). Tests T12, T13 (with AD4) and T17 of the ruling.
// SERIAL: the app listens on the fixed port 3000. Titles end [red if: <the fault that turns the test red>].
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { HANDLE_COOKIE, sessionWithHandle } from './helpers/handle';
import { company, enrolAgain, lockOnly, member, num, operatorReset, rowsAs, seatAs, seedBooks, val, type Books, type Member } from './helpers/locked';
import { publishKey } from './helpers/credential-keys';
import { ROOT } from './helpers/pg';
import { must } from './helpers/sql';
import { ORIGIN_HOST, ask, startWeb, type Reply, type Web } from './helpers/web-server';

// adapter-node's origin is https behind the proxy, whatever PUBLIC_ORIGIN's scheme (web-server.test.ts).
const ORIGIN = `https://${ORIGIN_HOST}`;
const ROUTES = join(ROOT, 'apps/web/src/routes');
/** The route manifest: every directory under routes that holds `file`, as a URL path. */
const routesWith = (file: string): string[] =>
  (readdirSync(ROUTES, { recursive: true }) as string[])
    .filter((p) => p.split(sep).at(-1) === file)
    .map((p) => `/${relative(ROUTES, join(ROUTES, p, '..')).split(sep).join('/')}`)
    .sort();
const methodsOf = async (route: string): Promise<string[]> =>
  Object.keys(await import(join(ROUTES, route, '+server.ts'))).filter((k) => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(k)).sort();

/** Signed-in pages with no parameter. Sign-in, sign-up and the invitation and passkey pages are user scope and outside the lock (ruling §2 W4). */
const PAGES = routesWith('+page.svelte').filter((r) => !r.includes('[') && !/^\/(sign-in|sign-up|invitation|passkey-offer)(\/|$)/.test(r));
const API = routesWith('+server.ts').filter((r) => r.startsWith('/api/v1/entities/[id]'));

let db: string;
let web: Web;
let entity: string;
let books: Books;
let founder: string;
let never: string;
const NAME = `Locked Holdings ${randomUUID().slice(0, 8)}`;

beforeAll(async () => {
  db = cloneMigrated();
  // POLY-205 §6.1: the link route answers the missing key before anything else, 503 for every signed-in caller, so this server gets a published key (made here, at run time)
  // and the POST /connections comparison below reaches authorisation as before.
  const pub = generateKeyPairSync('x25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  const keyFile = join(mkdtempSync(join(tmpdir(), 'poly166-key-')), 'credential_public_key');
  writeFileSync(keyFile, `k1 ${pub.toString('base64url')}\n`);
  await publishKey(db, 'k1', pub);
  web = await startWeb({ db, env: { CREDENTIAL_PUBLIC_KEY_FILE: keyFile } });
  const b = await company(db);
  entity = b.entity;
  founder = b.owner;
  must(`UPDATE public.entity SET name = '${NAME}' WHERE id = '${entity}'`, db);
  books = await seedBooks(db, entity, founder);
  never = (await company(db)).entity;
});
afterAll(async () => { await web?.stop(); });

const handleOf = (user: string): string => sessionWithHandle(db, user, { fresh: true }).handle;
const get = (handle: string, path: string): Promise<Reply> => ask(path, { headers: { cookie: `${HANDLE_COOKIE}=${handle}` } });
const send = (handle: string, method: string, path: string, body?: unknown): Promise<Reply> =>
  ask(path, {
    method,
    headers: { cookie: `${HANDLE_COOKIE}=${handle}`, origin: ORIGIN, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function seated(role: 'viewer' | 'manager' | 'owner'): Promise<Member> {
  const u = await member(db);
  seatAs(db, entity, u.id, role);
  return u;
}

describe('T12: neither state lets an unenrolled member read or act on a shared entity (AC4)', () => {
  let u: Member;
  let handle: string;
  beforeAll(async () => {
    u = await seated('owner');
    await operatorReset(db, u.email);
    handle = handleOf(u.id);
  });

  it('pending reset: every page is a 303 to set-up and the entity API is 403 second_step_required [red if: the redirect stops firing for a pending reset]', async () => {
    expect(PAGES.length).toBeGreaterThan(5);
    for (const page of PAGES.filter((p) => p !== '/settings/second-step')) {
      const r = await get(handle, `${page}?entity=${entity}`);
      expect.soft([r.status, String(r.headers.location ?? '').split('?')[0]], page).toEqual([303, '/settings/second-step']);
    }
    const r = await get(handle, `/api/v1/entities/${entity}/custodial-accounts`);
    expect([r.status, JSON.parse(r.body)]).toEqual([403, { code: 'second_step_required' }]);
  });

  it('locked only (the reset row removed by the fixture): no redirect, and the database refuses the reads and the write [red if: the redirect is kept for a locked user, or R2/R3 are reverted]', async () => {
    must(`DELETE FROM app.reset_code WHERE user_id = '${u.id}'`, db);
    for (const page of PAGES) {
      const r = await get(handle, `${page}?entity=${entity}`);
      expect.soft(String(r.headers.location ?? ''), `${page}: no redirect to set-up`).not.toContain('/settings/second-step');
      expect.soft(r.status, page).toBeLessThan(500);
      expect.soft(r.body, `${page} names no locked entity`).not.toContain(NAME);
    }
    for (const path of ['custodial-accounts', 'members', 'invitations']) {
      const r = await get(handle, `/api/v1/entities/${entity}/${path}`);
      expect.soft(r.body, path).not.toContain(NAME);
      expect.soft(r.body, path).not.toContain(books.custodial);
      expect.soft(r.body, path).not.toContain(founder);
    }
    const count = () => num(db, `SELECT count(*) FROM public.custodial_account WHERE entity_id = '${entity}'`);
    const before = count();
    const w = await send(handle, 'POST', `/api/v1/entities/${entity}/custodial-accounts`, { name: 'x', institution: 'y', accountType: 'checking' });
    expect(w.status, w.body).toBe(404);
    expect(count()).toBe(before);
    expect((await rowsAs(db, u.id, 'SELECT count(*)::int AS n FROM public.journal_line WHERE entity_id = $1', [entity]))[0].n).toBe(0);
  });

  it('enrolled again, the same member reads the entity by the same requests [positive case]', async () => {
    enrolAgain(db, u.id);
    const r = await get(handle, `/api/v1/entities/${entity}/custodial-accounts`);
    expect(r.status, web.out().slice(-1500)).toBe(200);
    expect(r.body).toContain(books.custodial);
    expect((await get(handle, `/custodial-accounts?entity=${entity}`)).body).toContain(NAME);
  });
});

describe('T13: a locked id answers exactly as an id the user never held', () => {
  let locked: string;
  let enrolled: string;
  let lockedUser: Member;
  beforeAll(async () => {
    lockedUser = await seated('owner');
    lockOnly(db, lockedUser.id);
    locked = handleOf(lockedUser.id);
    enrolled = handleOf((await seated('owner')).id);
  });

  /** The ids differ between the two requests by construction, so each answer has its own id masked before comparing. */
  const masked = (r: Reply, id: string) => ({
    status: r.status,
    location: String(r.headers.location ?? '').replaceAll(id, 'ID'),
    body: r.body.replaceAll(id, 'ID').replace(/nonce="[^"]*"/g, 'nonce=""'),
  });

  /** A body each route accepts, so the answer comes from authorisation and not from validation. */
  const bodies = (): Record<string, unknown> => {
    const line = { accountId: books.income, side: 'debit', amount: '12.50', memo: null };
    const row = { rawTransactionId: books.raw, draftVersion: 1, amount: '-12.5000', postedDate: '2026-01-05' };
    return {
      'POST /offers': { userId: founder, role: 'manager' },
      'POST /custodial-accounts': { name: 'x', institution: 'y', accountType: 'checking' },
      'POST /connections': { provider: 'fake' },
      'POST /invitations': { email: 't13@qa.test', role: 'viewer' },
      'PATCH /provider-accounts/[pa]': { custodialAccountId: null },
      'PATCH /members/[userId]': { role: 'viewer' },
      'POST /export': {}, // POLY-110: the hooks answer a bodyless POST 415; the answer under test is the lock's
      // a valid header line, so the answer under test is the lock's and not the body check's (the route checks the body shape first)
      'POST /export/recheck': (id: string) => ({ format: 'polycarpic.export', format_version: 1, entity: { id, type: 'trust', name: 'x' }, exported_at: '2026-01-01T00:00:00.000000Z', marker: '1',
        head: { journal_number: '1', entry_hash: 'a'.repeat(64), alg_version: 1 }, head_reason: null, tables: ['public.journal_entry'], counts: { 'public.journal_entry': 1 }, rows: 1 }),
      // POLY-65: a valid body for each new write, so the answer under test is the lock's and not the body check's
      'POST /accounts': { parentId: books.cash, name: 'Locked probe' },
      'PATCH /accounts/[accountId]': { name: 'Locked probe' },
      // POLY-212 §6: a well-formed move body (a uuid parent, one expected number), so the answer under test is the lock's and not the body check's
      'POST /accounts/[accountId]/move': { parentId: books.income, expect: ['1000-001'] },
      'PUT /provider-categories': { provider: 'fake', providerCategory: 'LOCKED_PROBE', accountId: books.income },
      'POST /drafts/post': { rows: [row], lines: [line] },
      'POST /drafts/post-selected': { rows: [{ ...row, basis: { kind: 'saved', line } }] },
      // POLY-211: a valid hand entry (and correction), so the answer under test is the lock's and not the body check's
      'POST /journal-entries': { kind: 'entry', postingDate: '2026-01-15', description: 'Locked probe', lines: [{ accountId: books.cash, side: 'debit', amount: '1.00', memo: null }, { accountId: books.income, side: 'credit', amount: '1.00', memo: null }] },
      'POST /journal-entries/[entryId]/correct': { kind: 'entry', postingDate: '2026-01-15', description: 'Locked probe', lines: [{ accountId: books.cash, side: 'debit', amount: '1.00', memo: null }, { accountId: books.income, side: 'credit', amount: '1.00', memo: null }] },
      // POLY-222 §5: a well-formed ungroup body (two groups, so the shape check passes and the lock answers first)
      // POLY-223 §4: a well-formed combine body (two ids, no lines), so the shape check passes and the lock answers first
      'POST /journal-entries/combine': { entryIds: ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'], description: 'Locked probe', lines: [] },
      'POST /journal-entries/[entryId]/ungroup': { groups: [{ rawTransactionIds: ['00000000-0000-4000-8000-000000000001'], description: 'Locked probe', accountId: books.income }, { rawTransactionIds: ['00000000-0000-4000-8000-000000000002'], description: 'Locked probe', accountId: books.income }] },
      // POLY-220: a valid move body, so the answer under test is the lock's and not the body check's
      'POST /custodial-accounts/[ca]/feed-start': { date: '2026-01-10', reason: 'Locked probe' },
      'PUT /drafts/[rawTransactionId]': { draftVersion: 1, lines: null, memo: null },
      // POLY-204: Sync now takes an empty JSON body (the hooks answer a bodyless POST 415); the schedule a valid choice
      'POST /connections/[cid]/sync': {},
      'PUT /import-schedule': { schedule: 'daily' },
    };
  };

  it('every entities/[id] route and method from the manifest: identical status and body, never a 500, nothing written [red if: a route reads a locked entity without RLS, or answers it differently]', async () => {
    expect(API.length).toBeGreaterThanOrEqual(11);
    // POLY-65 Addendum 8: the sweep must reach the chart read, the account writes (POLY-210) and the bank-category map, and the Rules page
    for (const r of ['/chart', '/accounts', '/accounts/[accountId]', '/provider-categories']) expect(API, r).toContain(`/api/v1/entities/[id]${r}`);
    expect(PAGES, 'the Rules page is swept').toContain('/transactions/rules');
    const rule = val(db, `SELECT id FROM public.rule WHERE entity_id = '${entity}'`);
    const fill = (route: string, id: string) => route.replace('[id]', id).replace('[pa]', books.providerAccount).replace('[ca]', books.custodial).replace('[userId]', founder).replace('[rawTransactionId]', books.raw).replace('[ruleId]', rule).replace('[entryId]', '00000000-0000-4000-8000-0000000000e1').replace('[accountId]', books.income);
    const snapshot = () => val(db, `SELECT (SELECT count(*) FROM public.audit_event) || '|' || (SELECT count(*) FROM public.custodial_account) || '|' || (SELECT count(*) FROM public.journal_entry) || '|' || (SELECT count(*) FROM public.invitation) || '|' || (SELECT count(*) FROM public.rule) || '|' || (SELECT string_agg(version::text, ',' ORDER BY id) FROM public.draft)`);
    const before = snapshot();
    let asked = 0;
    for (const route of API) {
      for (const method of await methodsOf(route)) {
        const key = `${method} ${route.replace('/api/v1/entities/[id]', '')}`;
        const body = bodies()[key];
        if (method !== 'GET' && method !== 'DELETE') expect(body, `give ${key} a body: a new route needs one`).toBeDefined();
        // POLY-220: [ca] now fills, so the two GETs that take a query need a valid one for the answer under test to be the lock's
        const query = key === 'DELETE /rules/[ruleId]' ? '?version=1' : key === 'GET /accounts/[accountId]/move-preview' ? `?parentId=${books.income}`: key === 'GET /custodial-accounts/[ca]/feed-start' ? '?date=2026-01-10' : key === 'GET /custodial-accounts/[ca]/duplicates' ? '?date=2026-01-10&direction=increase&amount=1.00' : '';
        const one = async (id: string) => masked(method === 'GET' ? await get(locked, fill(route, id) + query) : await send(locked, method, fill(route, id) + query, typeof body === 'function' ? (body as (i: string) => unknown)(id) : body), id);
        const a = await one(entity);
        const b = await one(never);
        expect.soft(a, key).toEqual(b);
        expect.soft(a.status, `${key}: ${a.body}`).toBeLessThan(500);
        expect.soft(a.status, `${key}: the body reached authorisation`).not.toBe(400);
        asked++;
      }
    }
    expect(asked).toBeGreaterThanOrEqual(14);
    expect(snapshot()).toBe(before);
    const control = await get(enrolled, `/api/v1/entities/${entity}/custodial-accounts`);
    expect(control.status, 'the comparison can tell a held id apart').toBe(200);
  });

  it('every signed-in page and its data request with ?entity=: identical status and HTML, never a 500; an enrolled member\'s differ (AD4) [red if: a page loads or names a locked entity]', async () => {
    let differs = 0;
    for (const page of PAGES) {
      for (const path of [page, `${page === '/' ? '' : page}/__data.json`]) {
        const a = await get(locked, `${path}?entity=${entity}`);
        const b = await get(locked, `${path}?entity=${never}`);
        expect.soft(masked(a, entity), path).toEqual(masked(b, never));
        expect.soft(a.status, path).toBeLessThan(500);
        expect.soft(a.body, `${path} names no locked entity`).not.toContain(NAME);
        const c = await get(enrolled, `${path}?entity=${entity}`);
        const d = await get(enrolled, `${path}?entity=${never}`);
        if (masked(c, entity).body !== masked(d, never).body) differs++;
      }
    }
    expect(differs, 'positive control: for an enrolled member the held id changes the page').toBeGreaterThan(0);
  });
});

describe('T17: a reset user whose own Person is hidden reaches the set-up page (R7)', () => {
  it('200 on /settings/second-step, still one Person, no unique violation logged; again on a second request [red if: provisionPerson inserts a second Person (500 on every request)]', async () => {
    const u = await member(db);
    await operatorReset(db, u.email);
    const handle = handleOf(u.id);
    expect((await rowsAs(db, u.id, 'SELECT count(*)::int AS n FROM public.entity WHERE self_user_id = $1', [u.id]))[0].n, 'the Person is hidden').toBe(0);
    for (const path of ['/settings/second-step', '/settings/second-step']) {
      const r = await get(handle, path);
      expect(r.status, `${path}: ${web.out().slice(-600)}`).toBe(200);
    }
    expect(num(db, `SELECT count(*) FROM public.entity WHERE self_user_id = '${u.id}'`)).toBe(1);
    expect(web.out()).not.toMatch(/23505|session\.provision_failed/);
  });
});

// Addendum 4: under a pending reset the Person provisionPerson has just made is hidden too.
describe('T23: a reset user with no own Person reaches the set-up page (Addendum 4)', () => {
  it('200 on /settings/second-step and exactly one Person is then theirs; again on a second request [red if: the empty read-back throws (500 on every page, so they can never enrol)]', async () => {
    const { owner } = await company(db); // enrolled, with a Business and no Person
    await operatorReset(db, val(db, `SELECT email FROM public."user" WHERE id = '${owner}'`));
    const persons = () => num(db, `SELECT count(*) FROM public.entity WHERE self_user_id = '${owner}'`);
    expect(persons(), 'no Person before').toBe(0);
    const handle = handleOf(owner);
    for (const n of [1, 2]) {
      const r = await get(handle, '/settings/second-step');
      expect(r.status, `request ${n}: ${web.out().slice(-600)}`).toBe(200);
      expect(persons(), `after request ${n}`).toBe(1);
    }
  });
});
