// POLY-225 the route, POST /api/v1/me/search (ruling.md §4 @ c5a0a87f5; security.md SC4, SC7). Statuses, codes, headers and log fields
// are the ruling's. SC4's C-33 canary: one canary q sent through 200, 422 (too short, too long, unknown key), 429, 503 (search_timeout,
// forced by a planted slow app.visible_entities()) and a planted 500, then found in no log line and no non-200 body.
// Fixture identities: this file's own fedWorld; rate-limit tests use fresh users with their own addresses. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { clearLog, logLines, logStream, rawLog } from './helpers/web-log';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});
import { fedWorld } from './helpers/feeds';
import { must } from './helpers/pg';
import { one, type World } from './helpers/posting';
import { ownPerson, postedBank, searchRoute, seat, waiting } from './helpers/search';

let db: string;
let w: World;
const CANARY = 'zqxcanaryseven';
const STD = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v', 'request_id', 'requestId']);

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  await postedBank(w, 'Route Probe');
  waiting(w, 'Route Waiting');
});
afterAll(async () => { await disconnect(); });

const noStoreNoCookie = (a: { headers: Headers }) => {
  expect(a.headers.get('cache-control')).toBe('no-store');
  expect(a.headers.get('set-cookie')).toBeNull();
};
/** Freeze Date one second into the next minute, so a burst shares one fixed window. */
const inOneWindow = async <T>(fn: () => Promise<T>): Promise<T> => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try { vi.setSystemTime((Math.floor(Date.now() / 60_000) + 1) * 60_000 + 1_000); return await fn(); } finally { vi.useRealTimers(); }
};

describe('200 (§4)', () => {
  it('a match: 200 application/json, no-store, no set-cookie, the six keys  [red if: the route is missing]', async () => {
    const a = await searchRoute(w.manager, { q: 'route' });
    expect(a.status, a.text).toBe(200);
    expect(a.headers.get('content-type')).toContain('application/json');
    noStoreNoCookie(a);
    expect(Object.keys(a.body).sort()).toEqual(['accounts', 'entities', 'journalEntry', 'posted', 'totals', 'unposted']);
  });
  it('q of exactly 2 and exactly 100 characters after trim are admitted', async () => {
    expect((await searchRoute(w.manager, { q: ' ro ' })).status).toBe(200);
    expect((await searchRoute(w.manager, { q: `  ${'r'.repeat(100)}  ` })).status).toBe(200);
  });
  it('each group value is admitted', async () => {
    for (const group of ['accounts', 'posted', 'unposted']) expect((await searchRoute(w.manager, { q: 'route', group })).status, group).toBe(200);
  });
  it('a GET is not a search (POST only, so q never sits in a URL)  [red if: a GET handler]', async () => {
    const { api } = await import('./helpers/web-api');
    const g = await api('GET', `/api/v1/me/search?q=route`, { handle: w.manager.handle });
    expect(g.status).not.toBe(200);
  });
});

describe('401 and 422 (§4)', () => {
  it('signed out: 401, no-store  [red if: answered without a session]', async () => {
    const a = await searchRoute(null, { q: 'route' });
    expect(a.status).toBe(401);
    noStoreNoCookie(a);
  });
  it.each([
    ['q missing', {}],
    ['q one character', { q: 'r' }],
    ['q two spaces and one character', { q: '  r  ' }],
    ['q empty', { q: '' }],
    ['q 101 characters', { q: 'r'.repeat(101) }],
    ['q over 100 after NFKC (U+FDFA expands to 18)', { q: 'ﷺ'.repeat(6) }],
    ['q not a string', { q: 42 }],
    ['q null', { q: null }],
    ['an unknown key', { q: 'route', entityId: '00000000-0000-4000-8000-000000000001' }],
    ['an entity list from the client', { q: 'route', entities: ['00000000-0000-4000-8000-000000000001'] }],
    ['group not one of the three', { q: 'route', group: 'entities' }],
    ['an array body', ['route']],
  ])('%s: 422 {code:"bad_query"}, no-store  [red if: the body is not closed or q not bounded]', async (_l, body) => {
    const a = await searchRoute(w.manager, body);
    expect(refusal(a)).toEqual(refused(422, 'bad_query'));
    noStoreNoCookie(a);
  });
  it('malformed JSON: 422 {code:"bad_query"}', async () => {
    expect(refusal(await searchRoute(w.manager, undefined, { raw: '{"q": "rou' }))).toEqual(refused(422, 'bad_query'));
  });
  it('a body over 1 KB is refused with a {code} body, no-store, never 200  [red if: a large body is parsed]', async () => {
    const a = await searchRoute(w.manager, undefined, { raw: JSON.stringify({ q: 'route', pad: 'x'.repeat(1100) }) });
    expect(a.status).toBeGreaterThanOrEqual(400);
    expect(a.status).toBeLessThan(500);
    expect(Object.keys(a.body ?? {})).toEqual(['code']);
    noStoreNoCookie(a);
  });
  it('a body that is not application/json is refused with a {code} body, never 200  [red if: a form or text body is read]', async () => {
    for (const ct of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
      const a = await searchRoute(w.manager, undefined, { raw: JSON.stringify({ q: 'route' }), headers: { 'content-type': ct } });
      expect(a.status, ct).toBeGreaterThanOrEqual(400);
      expect(a.status, ct).toBeLessThan(500);
      expect(Object.keys(a.body ?? {}), ct).toEqual(['code']);
    }
  });
});

describe('429: action search, 120 per account and 360 per address a minute (§4)', () => {
  it('the 121st request of a minute from one account is 429 {code:"too_many"}, no-store  [red if: not rate-limited, or another action\'s budget]', async () => {
    const u = signedIn(db);
    seat(w, u, 'viewer');
    const answers = await inOneWindow(async () => {
      const s: number[] = [];
      for (let i = 0; i < 121; i++) s.push((await searchRoute(u, { q: 'route' })).status);
      return s;
    });
    expect(answers.slice(0, 120).every((x) => x === 200), 'the first 120 are 200').toBe(true);
    expect(answers[120]).toBe(429);
  });
  it('the 361st request of a minute from one address, across accounts, is 429  [red if: no per-address limit]', async () => {
    const users = [0, 1, 2, 3].map(() => { const u = signedIn(db); seat(w, u, 'viewer'); return u; });
    const xff = { 'x-forwarded-for': '10.225.9.9' };
    const last = await inOneWindow(async () => {
      for (const u of users.slice(0, 3)) for (let i = 0; i < 120; i++) { const a = await searchRoute(u, { q: 'route' }, { headers: xff }); if (a.status !== 200) return `early ${a.status}`; }
      return refusal(await searchRoute(users[3]!, { q: 'route' }, { headers: xff }));
    });
    expect(last).toEqual(refused(429, 'too_many'));
  }, 120_000);
});

describe('SC4: the canary query is in no log line and no non-200 body (C-33)', () => {
  let original: string;
  const plant = (body: string) => must(`CREATE OR REPLACE FUNCTION app.visible_entities() RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $f$ BEGIN ${body} END $f$;`, db);
  beforeAll(() => { original = one(db, `SELECT pg_get_functiondef('app.visible_entities()'::regprocedure)`); });
  const restore = () => must(original, db);

  it('one search.done line per request with outcome, status, latency_ms and nothing else of its own; no q, token, count or entity id  [red if: a field added]', async () => {
    clearLog();
    const a = await searchRoute(w.manager, { q: `${CANARY} route` });
    expect(a.status, a.text).toBe(200);
    const done = logLines().filter((l) => l.event === 'search.done');
    expect(done).toHaveLength(1);
    expect(Object.keys(done[0]!).filter((k) => !STD.has(k)).sort()).toEqual(['latency_ms', 'outcome', 'status']);
    expect(done[0]!.status).toBe(200);
    expect(typeof done[0]!.latency_ms).toBe('number');
    expect(rawLog()).not.toContain(CANARY);
    expect(rawLog()).not.toContain(w.e);
  });
  it('422 too short, too long and unknown key: {code} only, the canary in no body and no log line', async () => {
    clearLog();
    for (const body of [{ q: CANARY.slice(0, 1) }, { q: `${CANARY} ${'r'.repeat(100)}` }, { q: CANARY, extra: CANARY }]) {
      const a = await searchRoute(w.manager, body);
      expect(refusal(a)).toEqual(refused(422, 'bad_query'));
      expect(a.text).not.toContain(CANARY);
    }
    expect(rawLog()).not.toContain(CANARY);
    expect(rawLog()).not.toContain(CANARY.slice(0, 1) + '"');
  });
  it('429: the canary in no body and no log line, nor in any rate-limit key  [red if: the key holds q]', async () => {
    const u = signedIn(db);
    seat(w, u, 'viewer');
    clearLog();
    const last = await inOneWindow(async () => {
      for (let i = 0; i < 120; i++) await searchRoute(u, { q: `${CANARY}${i}` });
      return searchRoute(u, { q: CANARY });
    });
    expect(refusal(last)).toEqual(refused(429, 'too_many'));
    expect(last.text).not.toContain(CANARY);
    expect(rawLog()).not.toContain(CANARY);
  }, 60_000);
  it('503 search_timeout when a statement runs past the 3 s limit; the canary nowhere; the connection keeps no limit after  [red if: timeout not set, set session-wide, or q logged]', async () => {
    plant(`PERFORM pg_catalog.pg_sleep(4); RETURN '{}'::uuid[];`);
    clearLog();
    let a;
    try { a = await searchRoute(w.manager, { q: CANARY }); } finally { restore(); }
    expect(refusal(a)).toEqual(refused(503, 'search_timeout'));
    expect(a.text).not.toContain(CANARY);
    expect(rawLog()).not.toContain(CANARY);
    const done = logLines().filter((l) => l.event === 'search.done');
    expect(done.map((l) => l.status)).toEqual([503]);
    // transaction-local: every pooled connection answers with the server's own setting afterwards
    const { withSession } = await import('../../packages/db/src/index.ts');
    const { clientOf } = await import('../../packages/db/src/auth.ts');
    const seen = await Promise.all(Array.from({ length: 10 }, () => withSession(w.manager.handle, async (tx) => (await clientOf(tx as never).query('SHOW statement_timeout')).rows[0].statement_timeout as string)));
    for (const s of seen) expect(s).not.toBe('3s');
    // and the next search on the same pool still runs under its own 3 s limit (the route sets it each time)
    expect((await searchRoute(w.manager, { q: 'route' })).status).toBe(200);
  }, 60_000);
  it('a planted 500 (the membership read raises): the fixed 500 body, the canary nowhere  [red if: the error or q reaches a body or a line]', async () => {
    plant(`RAISE EXCEPTION 'planted search failure';`);
    clearLog();
    let a;
    try { a = await searchRoute(w.manager, { q: CANARY }); } finally { restore(); }
    expect(a.status).toBe(500);
    expect(a.text).not.toContain(CANARY);
    expect(a.text).not.toContain('planted search failure');
    expect(rawLog()).not.toContain(CANARY);
  });
});

describe('the read is read-only and holds no entity of the client (§3, §4)', () => {
  it('a manager of two entities: the answer names both; the request body names none', async () => {
    const x = await fedWorld(db);
    seat(x, w.manager, 'manager');
    const a = await searchRoute(w.manager, { q: 'route' });
    expect(a.body.entities.map((e: { id: string }) => e.id).sort()).toEqual([w.e, x.e, ownPerson(db, w.manager)].sort()); // + the own Person hooks.server.ts provisions
  });
});
