// POLY-206 (POLY-206d): the four General Ledger API reads through the real hooks (helpers/web-api.ts), per seceng-206-read.md:
// G2 (one 404, Q-S2), G4 (who posted, D54), G5 (same body per role), G6 (strict bodies), G7 (reads write nothing), G8 (inputs bounded),
// G10 (ledger_read: 120 a minute per account), G11 (nothing logged), G13 (no route names a computed line). Titles end [red if: …].
//   GET /api/v1/entities/{id}/chart                                  (exists; gains balances)
//   GET /api/v1/entities/{id}/accounts/{accountId}/register?page&size&asOf
//   GET /api/v1/entities/{id}/journal-entries?from&to&sort&page&size&focus
//   GET /api/v1/entities/{id}/journal-entries/{entryId}
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloneMigrated } from './helpers/api';
import { fedWorld } from './helpers/feeds';
import { correctRoute, line, posted } from './helpers/manual';
import { count, rowsOf, type User, type World } from './helpers/posting';
import { lockOnly } from './helpers/locked';
import { ROOT } from './helpers/pg';
import { must } from './helpers/sql';
import { clearLog, logLines, logStream, rawLog } from './helpers/web-log';
import { api, connect, disconnect, signedIn, type Answer } from './helpers/web-api';
import { chartPath, entryPath, get, journalPath, registerPath } from './helpers/gl';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});

let db: string;
let A: World; // the path entity
let B: World; // another entity A's manager and viewer also hold
let C: World; // an entity none of A's users can read
let aEntry: string; let aFixed: string; let aAccount: string;
let bEntry: string; let bAccount: string; let cEntry: string; let cAccount: string;
let locked: User;
const UNKNOWN = '00000000-0000-4000-8000-00000000dead';
const Q = '?from=2026-01-01&to=2026-12-31';
const CANARY_DESC = 'QXCANARYDESC';

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  A = await fedWorld(db);
  B = await fedWorld(db);
  C = await fedWorld(db);
  aAccount = A.expenses; bAccount = B.expenses; cAccount = C.expenses;
  aEntry = (await posted(A, [line(A.expenses, 'debit', '12.00'), line(A.income, 'credit', '12.00')], { date: '2026-02-02', description: CANARY_DESC })).entryId;
  const fix = await correctRoute(A, A.manager, aEntry, { kind: 'entry', postingDate: '2026-02-03', description: 'fixed', lines: [line(A.expenses, 'debit', '13.00'), line(A.income, 'credit', '13.00')] });
  expect(fix.status, fix.text).toBe(201);
  aFixed = fix.body.replacement.entryId;
  bEntry = (await posted(B, [line(B.expenses, 'debit', '34.00'), line(B.income, 'credit', '34.00')], { date: '2026-02-02' })).entryId;
  cEntry = (await posted(C, [line(C.expenses, 'debit', '56.00'), line(C.income, 'credit', '56.00')], { date: '2026-02-02' })).entryId;
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${B.e}', '${A.manager.id}', 'manager'), ('${B.e}', '${A.viewer.id}', 'viewer')`, db);
  locked = signedIn(db);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${A.e}', '${locked.id}', 'viewer')`, db);
  lockOnly(db, locked.id);
});
afterAll(() => disconnect());

type Route = 'chart' | 'register' | 'list' | 'entry';
const ROUTES: Route[] = ['chart', 'register', 'list', 'entry'];
/** The route's path under entity `e`, with `id` as its account or entry id. */
const pathOf = (r: Route, e: string, id?: string): string =>
  r === 'chart' ? chartPath(e) : r === 'register' ? registerPath(e, id ?? aAccount) : r === 'list' ? `${journalPath(e)}${Q}` : entryPath(e, id ?? aEntry);
/** The comparable parts of a refusal: status, exact bytes, content type and cache header. */
const shape = (a: Answer) => ({ status: a.status, text: a.text, type: a.headers.get('content-type'), cache: a.headers.get('cache-control') });
const NOT_FOUND = { status: 404, text: '{"code":"not_found"}', type: 'application/json', cache: 'no-store' };

describe('G2 / Q-S2: one identical 404 on all four routes', () => {
  const entityCases = (r: Route): [string, User, string][] => [
    ['malformed entity id', A.manager, pathOf(r, 'not-a-uuid')],
    ['unknown entity', A.manager, pathOf(r, UNKNOWN)],
    ['non-member', A.outsider, pathOf(r, A.e)],
    ['locked seat', locked, pathOf(r, A.e)],
  ];
  const idCases = (r: 'register' | 'entry'): [string, User, string][] => {
    const [mine, other, hidden] = r === 'register' ? [aAccount, bAccount, cAccount] : [aEntry, bEntry, cEntry];
    void mine;
    return [
      [`malformed ${r} id`, A.manager, pathOf(r, A.e, 'not-a-uuid')],
      [`unknown ${r} id`, A.manager, pathOf(r, A.e, UNKNOWN)],
      [`${r} id of B, which the caller can read`, A.manager, pathOf(r, A.e, other)],
      [`${r} id of C, which the caller cannot read`, A.manager, pathOf(r, A.e, hidden)],
    ];
  };
  it.each(ROUTES)('%s: every refused case answers 404 {"code":"not_found"}, application/json, no-store, byte-identical [red if: an account or entry of another entity is looked up without entity_id (200 with empty rows), a 403 for any case, or one case differs by a byte]', async (r) => {
    const cases = [...entityCases(r), ...(r === 'register' || r === 'entry' ? idCases(r) : [])];
    for (const [label, u, p] of cases) expect(shape(await get(u, p)), `${r}: ${label}`).toEqual(NOT_FOUND);
  });
  it.each(ROUTES)('%s: viewer, manager and owner of A each get 200 (reads are viewer+, no 403) [red if: a read is gated at manager]', async (r) => {
    for (const who of ['viewer', 'manager', 'owner'] as const) expect((await get(A[who], pathOf(r, A.e))).status, who).toBe(200);
  });
  it('G13: the register refuses any id that is not an account of A, so the two computed equity lines have no register [red if: a pseudo-id for Retained earnings or Net income answers]', async () => {
    for (const id of ['retained-earnings', 'net-income', 'retainedEarnings', 'netIncome']) expect(shape(await get(A.manager, registerPath(A.e, id))), id).toEqual(NOT_FOUND);
  });
  it('a 400 never comes before the entity gate: a non-member with a bad sort, a bad size and from > to gets the 404 [red if: input is checked before the gate, so a 400 confirms the entity]', async () => {
    for (const q of ['?from=2026-01-01&to=2026-12-31&sort=nope', '?from=2026-12-31&to=2026-01-01', '?from=2026-01-01&to=2026-12-31&size=7']) {
      expect(shape(await get(A.outsider, `${journalPath(A.e)}${q}`)), q).toEqual(NOT_FOUND);
    }
    expect(shape(await get(A.outsider, `${registerPath(A.e, aAccount)}?size=7`))).toEqual(NOT_FOUND);
  });
});

describe('G8: inputs bounded, after the gate; 400 invalid', () => {
  const INVALID = { status: 400, text: '{"code":"invalid"}', type: 'application/json', cache: 'no-store' };
  it.each([
    ['size outside {25, 50, 100}', '&size=10'],
    ['size 100000', '&size=100000'],
    ['page 0', '&page=0'],
    ['page 100001', '&page=100001'],
    ['page 1.5', '&page=1.5'],
    ['a bad sort', '&sort=posting_date'],
    ['a sort carrying SQL', '&sort=posting_date;--'],
  ])('the journal list: %s -> 400 invalid [red if: the bound or the sort lookup is dropped]', async (_l, q) => {
    expect(shape(await get(A.manager, `${journalPath(A.e)}${Q}${q}`))).toEqual(INVALID);
  });
  it.each([
    ['from after to', '?from=2026-12-31&to=2026-01-01'],
    ['an impossible date', '?from=2026-02-30&to=2026-12-31'],
    ['a date in another form', '?from=01/02/2026&to=2026-12-31'],
    ['an empty from (empty is a bad value, not absent)', '?from=&to=2026-12-31'],
    ['an empty sort', '?from=2026-01-01&to=2026-12-31&sort='],
  ])('the journal list: %s -> 400 invalid [red if: dates are not checked]', async (_l, q) => {
    expect(shape(await get(A.manager, `${journalPath(A.e)}${q}`))).toEqual(INVALID);
  });
  it.each([['size 10', '?size=10'], ['page 0', '?page=0'], ['page 100001', '?page=100001']])('the register: %s -> 400 invalid [red if: the register takes any size or page]', async (_l, q) => {
    expect(shape(await get(A.manager, `${registerPath(A.e, aAccount)}${q}`))).toEqual(INVALID);
  });
  it.each(['25', '50', '100'])('size %s is admitted on both lists [red if: an allowed size is refused]', async (s) => {
    expect((await get(A.manager, `${journalPath(A.e)}${Q}&size=${s}`)).status).toBe(200);
    expect((await get(A.manager, `${registerPath(A.e, aAccount)}?size=${s}`)).status).toBe(200);
  });
  it('a focus that is not an entry of A is ignored: junk, an unknown uuid and B\'s entry all give the no-focus body [red if: focus is looked up outside A, or junk focus is a 400 or a 500]', async () => {
    const base = await get(A.manager, `${journalPath(A.e)}${Q}`);
    expect(base.status).toBe(200);
    for (const f of ['junk', UNKNOWN, bEntry]) expect((await get(A.manager, `${journalPath(A.e)}${Q}&focus=${f}`)).text, f).toBe(base.text);
  });
  it('no new ledger module passes a non-literal to sql.raw [red if: sql.raw(sort) or any input reaches SQL text]', () => {
    const dir = join(ROOT, 'packages/ledger/src');
    const hits: string[] = [];
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
      const src = readFileSync(join(dir, f), 'utf8');
      if (!/export (async )?function (accountRegister|journalEntries|ledgerEntry|chartBalances)\b/.test(src)) continue; // the modules that define the four reads
      for (const m of src.matchAll(/sql\.raw\(\s*([^)]*)\)/g)) if (!/^(['"`])[^'"`$]*\1$/.test(m[1]!.trim())) hits.push(`${f}: sql.raw(${m[1]})`);
    }
    expect(hits).toEqual([]);
  });
});

describe('G4 (D54): who posted', () => {
  const scan = (v: unknown, path = '$', out: string[] = []): string[] => {
    if (Array.isArray(v)) v.forEach((x, i) => scan(x, `${path}[${i}]`, out));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (/^actor_?id$/i.test(k) || k === 'actor_id') out.push(`${path}.${k}`); scan(x, `${path}.${k}`, out); }
    return out;
  };
  it('POLY-198: a viewer: no body of the four carries the posting manager\'s id or an actorId/actor_id key; list, entry and trail name the poster exactly as a manager reads them [red if: TrailEntry is serialised without byOf, the viewer gets a nameless poster, or an id rides with the name]', async () => {
    const bodies = await Promise.all([get(A.viewer, chartPath(A.e)), get(A.viewer, registerPath(A.e, aAccount)), get(A.viewer, `${journalPath(A.e)}${Q}`), get(A.viewer, entryPath(A.e, aFixed))]);
    for (const a of bodies) {
      expect(a.status, a.text).toBe(200);
      expect(a.text.includes(A.manager.id), 'manager id').toBe(false);
      expect(scan(a.body)).toEqual([]);
    }
    const [, , list, entry] = bodies.map((x) => x.body);
    const asManager = await Promise.all([get(A.manager, `${journalPath(A.e)}${Q}`), get(A.manager, entryPath(A.e, aFixed))]);
    const [mList, mEntry] = asManager.map((x) => x.body);
    expect(list.rows.map((r: any) => [r.journalNumber, r.postedBy])).toEqual(mList.rows.map((r: any) => [r.journalNumber, r.postedBy]));
    expect(list.rows.some((r: any) => r.postedBy.kind === 'member' && r.postedBy.name === A.manager.name), 'a row names the manager').toBe(true);
    expect(entry.postedBy).toEqual(mEntry.postedBy);
    expect(entry.trail.length).toBeGreaterThan(0);
    expect(entry.trail.map((t: any) => t.postedBy)).toEqual(mEntry.trail.map((t: any) => t.postedBy));
    for (const by of [entry.postedBy, ...entry.trail.map((t: any) => t.postedBy), ...list.rows.map((r: any) => r.postedBy)]) expect(['member', 'former']).toContain(by.kind);
  });
  it('the register carries no who-posted field at all [red if: register rows gain postedBy or an actor]', async () => {
    const r = (await get(A.manager, registerPath(A.e, aAccount))).body;
    for (const row of r.rows) for (const k of ['postedBy', 'actorId', 'actor_id', 'actorKind']) expect(row, k).not.toHaveProperty(k);
  });
  it('a manager: a current member reads {kind:"member", name}; a removed member reads {kind:"former"}; never "Rule" or "System" [red if: a former member\'s name is sent, or an actor kind other than user is drawn]', async () => {
    const w = await fedWorld(db);
    const gone = signedIn(db, { name: `Gina Gone-${Math.random().toString(36).slice(2, 6)}` });
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${gone.id}', 'manager')`, db);
    const e1 = (await posted(w, [line(w.expenses, 'debit', '1.00'), line(w.income, 'credit', '1.00')], { date: '2026-03-03', user: gone })).entryId;
    const e2 = (await posted(w, [line(w.expenses, 'debit', '2.00'), line(w.income, 'credit', '2.00')], { date: '2026-03-04' })).entryId;
    must(`DELETE FROM public.membership WHERE entity_id = '${w.e}' AND user_id = '${gone.id}'`, db);
    const list = await get(w.manager, `${journalPath(w.e)}${Q}`);
    const by = (id: string) => list.body.rows.find((x: any) => x.entryId === id).postedBy;
    expect(by(e1)).toEqual({ kind: 'former' });
    expect(by(e2)).toEqual({ kind: 'member', name: w.manager.name });
    expect(list.text.includes(gone.name)).toBe(false);
    expect((await get(w.manager, entryPath(w.e, e1))).body.postedBy).toEqual({ kind: 'former' });
    expect(/"(Rule|System)"/.test(list.text)).toBe(false);
  });
});

describe('G5: one body per role, but for who-posted and canCorrect', () => {
  const mask = (v: any): any => {
    if (Array.isArray(v)) return v.map(mask);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'postedBy' && k !== 'canCorrect').map(([k, x]) => [k, mask(x)]));
    return v;
  };
  it.each(['register', 'list', 'entry'] as const)('%s: the viewer\'s body equals the manager\'s once postedBy and canCorrect are masked [red if: a manager-only field reaches one role\'s body]', async (r) => {
    const v = (await get(A.viewer, pathOf(r, A.e, r === 'entry' ? aFixed : undefined))).body;
    const m = (await get(A.manager, pathOf(r, A.e, r === 'entry' ? aFixed : undefined))).body;
    expect(mask(v)).toEqual(mask(m));
  });
  it('the chart: every new field (asOf, period, equity, and each row\'s balance and total) is the same for a viewer and a manager [red if: balances differ by role or a manager-only figure is added]', async () => {
    const v = (await get(A.viewer, chartPath(A.e))).body;
    const m = (await get(A.manager, chartPath(A.e))).body;
    const pick = (t: any) => ({ asOf: t.asOf, period: t.period, equity: t.equity, rows: t.accounts.map((x: any) => [x.id, x.balance, x.total]) });
    expect(pick(v)).toEqual(pick(m));
  });
  it('canCorrect: false for a viewer, true for a manager on a live entry, false on the reversed original; a viewer\'s POST …/correct is still refused [red if: canCorrect is the only guard]', async () => {
    expect((await get(A.viewer, entryPath(A.e, aFixed))).body.canCorrect).toBe(false);
    expect((await get(A.manager, entryPath(A.e, aFixed))).body.canCorrect).toBe(true);
    expect((await get(A.manager, entryPath(A.e, aEntry))).body.canCorrect).toBe(false);
    const r = await correctRoute(A, A.viewer, aFixed, { kind: 'entry', postingDate: '2026-02-03', description: 'nope', lines: [line(A.expenses, 'debit', '1.00'), line(A.income, 'credit', '1.00')] });
    expect([403, 404]).toContain(r.status);
  });
});

describe('G6 and Q-S1: the bodies carry exactly the ruled keys', () => {
  it('a register row, a journal row and an entry leg have exactly their keys; every leg carries taxTag and custodial (Q-S1), nothing of custodial_account beyond [red if: a key is added to a body without the strict schema, or a leg loses taxTag]', async () => {
    const reg = (await get(A.manager, registerPath(A.e, aAccount))).body;
    expect(Object.keys(reg).sort()).toEqual(['account', 'asOf', 'balance', 'page', 'rows', 'size', 'total']);
    expect(Object.keys(reg.rows[0]).sort()).toEqual(['balance', 'credit', 'debit', 'description', 'entryId', 'journalNumber', 'lastOfYear', 'link', 'postingDate', 'status']);
    const list = (await get(A.manager, `${journalPath(A.e)}${Q}`)).body;
    expect(Object.keys(list).sort()).toEqual(['allTotal', 'from', 'page', 'rows', 'size', 'sort', 'to', 'total']);
    expect(Object.keys(list.rows[0]).sort()).toEqual(['amount', 'corrects', 'description', 'entryId', 'journalNumber', 'postedBy', 'postingDate', 'reversedBy', 'reverses', 'status']);
    const ent = (await get(A.manager, entryPath(A.e, aFixed))).body;
    expect(Object.keys(ent).sort()).toEqual(['amount', 'canCorrect', 'description', 'entryId', 'journalNumber', 'lines', 'postedAt', 'postedBy', 'postingDate', 'reversedBy', 'reverses', 'source', 'status', 'trail']);
    for (const leg of ent.lines) {
      expect(Object.keys(leg).sort()).toEqual(['accountId', 'amount', 'class', 'contra', 'custodial', 'memo', 'normalSide', 'number', 'path', 'side', 'taxTag']);
      expect(typeof leg.custodial).toBe('boolean');
    }
  });
  it('Q-S1: a viewer reads the tax treatment on every trail leg, the crossed-out ones included [red if: the trail leg has no taxTag, or a viewer\'s is blanked]', async () => {
    const ent = (await get(A.viewer, entryPath(A.e, aFixed))).body;
    const legs = ent.trail.flatMap((t: any) => t.lines);
    expect(legs.length).toBeGreaterThan(0);
    const tags = rowsOf(db, `SELECT id, coalesce(tax_tag, '') FROM public.ledger_account WHERE entity_id = '${A.e}'`);
    const tagOf = Object.fromEntries(tags.map(([id, t]) => [id, t || null]));
    for (const l of legs) expect(l.taxTag, l.accountId).toBe(tagOf[l.accountId]);
  });
  it('an imported entry\'s legs include its custodial legs, flagged custodial: true [red if: the read reuses entrySummaries, which drops custodial legs]', async () => {
    // A's checking account is fed; an import through @poly/ledger as in the other suites
    const { handPost, raw } = await import('./helpers/posting');
    const r = raw(A, { amount: '9.00', date: '2026-02-04', payee: 'Shop' });
    const { entry } = await handPost(A, A.manager, [r], [{ account: A.cash, amount: '9.00' }, { account: A.income, amount: '-9.00' }]);
    const ent = (await get(A.viewer, entryPath(A.e, entry))).body;
    expect(ent.lines.map((l: any) => [l.accountId, l.custodial]).sort()).toEqual([[A.cash, true], [A.income, false]].sort());
  });
});

describe('G7: reads write nothing', () => {
  it('the four routes, as viewer and manager, issue no write on any ledger, membership or audit table [red if: a read writes (a "last viewed" insert, an audit row)]', async () => {
    const tables = ['journal_entry', 'journal_line', 'ledger_account', 'audit_event', 'membership', 'entity', 'draft', 'raw_transaction'];
    must(`CREATE SCHEMA qa206w; CREATE TABLE qa206w.seen (t text); CREATE FUNCTION qa206w.note() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$ BEGIN INSERT INTO qa206w.seen VALUES (TG_TABLE_NAME); RETURN NULL; END $f$;`, db);
    for (const t of tables) must(`CREATE TRIGGER qa206_note AFTER INSERT OR UPDATE OR DELETE ON public.${t} FOR EACH STATEMENT EXECUTE FUNCTION qa206w.note()`, db);
    try {
      for (const u of [A.viewer, A.manager]) for (const r of ROUTES) expect((await get(u, pathOf(r, A.e, r === 'entry' ? aFixed : undefined))).status, r).toBe(200);
      expect(count(db, `SELECT count(*) FROM qa206w.seen`)).toBe(0);
      // the control: the detector sees a write
      await posted(A, [line(A.expenses, 'debit', '1.00'), line(A.income, 'credit', '1.00')], { date: '2026-02-05' });
      expect(count(db, `SELECT count(*) FROM qa206w.seen`)).toBeGreaterThan(0);
    } finally {
      for (const t of tables) must(`DROP TRIGGER IF EXISTS qa206_note ON public.${t}`, db);
      must(`DROP SCHEMA qa206w CASCADE`, db);
    }
  });
});

describe('G11: nothing of the read reaches the log', () => {
  const STD = new Set(['event', 'level', 'time', 'ts', 'msg', 'service', 'name', 'pid', 'hostname', 'v']);
  it('200s and refusals on all four: no query value, id, description or amount in any line; no `dropped`; no key beyond the standard ones [red if: the list route logs url.search, or any route logs an id]', async () => {
    clearLog();
    const q = `?from=2001-02-03&to=2001-02-04&sort=amount_desc&page=1&size=50&focus=${aFixed}`;
    const answers = [
      await get(A.manager, chartPath(A.e)),
      await get(A.manager, `${registerPath(A.e, aAccount)}?page=1&size=50`),
      await get(A.manager, `${journalPath(A.e)}${q}`),
      await get(A.manager, entryPath(A.e, aEntry)),
      await get(A.outsider, entryPath(A.e, aEntry)),
      await get(A.manager, `${journalPath(A.e)}?from=2001-02-04&to=2001-02-03`),
    ];
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200, 404, 400]);
    const raw = rawLog();
    for (const x of ['2001-02-03', '2001-02-04', aFixed, aEntry, aAccount, CANARY_DESC, '12.00', '13.00']) expect(raw.includes(x), x).toBe(false);
    expect(logLines().filter((l) => 'dropped' in l)).toEqual([]);
    expect(logLines().flatMap((l) => Object.keys(l).filter((k) => !STD.has(k)))).toEqual([]);
  });
});

describe('G10: the ledger_read bucket, 120 a minute per account, on the four API reads', () => {
  it.each(ROUTES)('%s: 120 reads by one account answer 200, the 121st 429 too_many [red if: the limit call is missing from this route]', async (r) => {
    const u = signedIn(db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${A.e}', '${u.id}', 'viewer')`, db);
    const p = pathOf(r, A.e, r === 'entry' ? aFixed : undefined);
    // The limiter's window is a fixed wall-clock minute: the clock is held so all 121 calls fall in one window (Date only; timers run).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now()); // the limiter reads Date.now at each call (PR #247), so the held clock reaches it
    const answers: Answer[] = [];
    try {
      for (let i = 0; i < 121; i++) answers.push(await api('GET', p, { handle: u.handle }));
    } finally {
      vi.useRealTimers();
    }
    expect(answers.slice(0, 120).every((a) => a.status === 200), answers.map((a) => a.status).join(',')).toBe(true);
    expect(shape(answers[120]!)).toEqual({ status: 429, text: '{"code":"too_many"}', type: 'application/json', cache: 'no-store' });
  });
});
