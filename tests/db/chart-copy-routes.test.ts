// POLY-209d: POST /api/v1/entities with a chart choice, through the real hooks and route (helpers/web-api.ts) on a real database
// (ruling §2 route body, T4, T5; seceng-209-read.md W5, W6). Codes and bodies are the ruling's and test-seam.md's; nothing here is taken
// from a builder's output. Titles end [red if: <wrong build>].
// Red before the build: the body takes neither chartTemplate nor copyFrom (400 invalid), and no copy exists.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { clearLog, logLines, logStream, rawLog } from './helpers/web-log';

vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m = await orig<typeof import('../../packages/config/src/log.ts')>();
  return { ...m, createLogger: (o: Parameters<typeof m.createLogger>[0]) => m.createLogger({ ...o, stream: logStream() }) };
});
import { lockOnly } from './helpers/locked';
import { must } from './helpers/pg';
import { tplName } from './helpers/chart-templates';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(async () => { await disconnect(); });

const MISSING = '00000000-0000-4000-8000-00000000c0de';
const val = (sql: string) => must(sql, db).rows[0]![0]!;
// Persons left out: a signed-in user's own Person is provisioned at their first request (provisionPerson), which is not the write under test.
const NOT_PERSON = `SELECT e.id FROM public.entity e WHERE e.self_user_id IS NULL`;
const counts = () => must(`SELECT (SELECT count(*) FROM (${NOT_PERSON}) x), (SELECT count(*) FROM public.membership WHERE entity_id IN (${NOT_PERSON})),
  (SELECT count(*) FROM public.ledger_account WHERE entity_id IN (${NOT_PERSON}))`, db).rows[0];
const create = (handle: string, extra: Record<string, unknown>, name = tplName('Route Copy'), type = 'trust', taxClassification = 'trust_grantor') =>
  api('POST', '/api/v1/entities', { handle, body: { name, type, taxClassification, ...extra } });
const seat = (entity: string, user: string, role: 'viewer' | 'manager') => must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);

/** A source Trust made by `owner` through the route, with an account name no other row carries (for the log-absence check). */
async function source(owner: { handle: string }): Promise<string> {
  const r = await create(owner.handle, { chartTemplate: 'trust' }, tplName('Route Source'));
  expect(r.status, r.text).toBe(201);
  return r.body.id as string;
}

describe('the body (ruling §2: chartTemplate or copyFrom, at most one, strict)', () => {
  it.each(['person', 'trust', 'corporation', 'bare'])('chartTemplate %s: 201, chart_template written [red if: a key is refused or not written]', async (key) => {
    const u = signedIn(db);
    const r = await create(u.handle, { chartTemplate: key }, tplName('Route Tpl'), 'holding', 'parent_pass_through');
    expect(r.status, r.text).toBe(201);
    expect(val(`SELECT chart_template FROM public.entity WHERE id = '${r.body.id}'`)).toBe(key);
  });
  it('no chart field: 201 with chart_template NULL (the type\'s template) [red if: the default is written as a key]', async () => {
    const u = signedIn(db);
    const r = await create(u.handle, {});
    expect(r.status, r.text).toBe(201);
    expect(val(`SELECT coalesce(chart_template, 'NULL') FROM public.entity WHERE id = '${r.body.id}'`)).toBe('NULL'); // psql drops an empty single-cell row
  });
  it.each([
    ['both fields', { chartTemplate: 'trust', copyFrom: MISSING }],
    ['base', { chartTemplate: 'base' }],
    ['an unknown key', { chartTemplate: 'nope' }],
    ['copyFrom not a uuid', { copyFrom: 'x' }],
    ['an extra field', { chartTemplate: 'trust', chartNames: 'corporation' }],
  ])('%s: 400 invalid, nothing created [red if: the body is not strict]', async (_l, extra) => {
    const u = signedIn(db);
    const before = counts();
    expect(refusal(await create(u.handle, extra))).toEqual(refused(400, 'invalid'));
    expect(counts()).toEqual(before);
  });
});

describe('T4 / W5: one copy_source refusal for every source the caller may not copy', () => {
  let owner: ReturnType<typeof signedIn>;
  let caller: ReturnType<typeof signedIn>;
  beforeAll(() => { owner = signedIn(db); caller = signedIn(db); });

  // Each case: [label, the source id the caller sends, set-up]. A viewer passes a has_role(…, 'viewer') check; a locked seat passes a membership
  // check that skips has_role; a purged entity passes a check that skips purged_at; a missing id is the only case a naive build gets right.
  const cases: [string, () => Promise<{ id: string; who: ReturnType<typeof signedIn> }>][] = [
    ['a missing id', async () => ({ id: MISSING, who: caller })],
    ['a non-member', async () => ({ id: await source(owner), who: caller })],
    ['a viewer', async () => { const id = await source(owner); seat(id, caller.id, 'viewer'); return { id, who: caller }; }],
    ['a locked seat (manager, no second step)', async () => {
      const locked = signedIn(db);
      const id = await source(owner);
      seat(id, locked.id, 'manager');
      lockOnly(db, locked.id);
      return { id, who: locked };
    }],
    ['a purged source the caller managed', async () => {
      const id = await source(owner);
      seat(id, caller.id, 'manager');
      must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${id}'`, db);
      return { id, who: caller };
    }],
  ];

  it('all five answer 404 {"code":"copy_source"}, no-store, byte-equal, and write no entity, membership or account [red if: any case answers otherwise, or differs from another by a byte]', async () => {
    const answers: { label: string; status: number; text: string; cache: string | null }[] = [];
    for (const [label, setUp] of cases) {
      const { id, who } = await setUp();
      const before = counts();
      const r = await create(who.handle, { copyFrom: id });
      answers.push({ label, status: r.status, text: r.text, cache: r.headers.get('cache-control') });
      expect(refusal(r), label).toEqual(refused(404, 'copy_source'));
      expect(counts(), `${label}: nothing written`).toEqual(before);
    }
    for (const a of answers) expect([a.status, a.text, a.cache], a.label).toEqual([answers[0]!.status, answers[0]!.text, answers[0]!.cache]);
  });
  it('positive: a manager of the source copies it, 201 [red if: the check asks for owner, or refuses a manager]', async () => {
    const id = await source(owner);
    seat(id, caller.id, 'manager');
    const r = await create(caller.handle, { copyFrom: id });
    expect(r.status, r.text).toBe(201);
    expect(val(`SELECT chart_template FROM public.entity WHERE id = '${r.body.id}'`)).toBe('trust');
  });
});

describe('T5 (400 half): Add account takes no number', () => {
  it('POST /api/v1/entities/{id}/accounts with a number is 400 invalid and adds nothing; the same body without it is 201 [red if: createAccountBody gains number]', async () => {
    const u = signedIn(db);
    const e = (await create(u.handle, { chartTemplate: 'trust' })).body.id as string;
    const parentId = val(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = 'assets'`);
    const before = val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`);
    const bad = await api('POST', `/api/v1/entities/${e}/accounts`, { handle: u.handle, body: { parentId, name: 'Numbered boat', number: '1000-777' } });
    expect(refusal(bad)).toEqual(refused(400, 'invalid'));
    expect(val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`)).toBe(before);
    const ok = await api('POST', `/api/v1/entities/${e}/accounts`, { handle: u.handle, body: { parentId, name: 'Numbered boat' } });
    expect(ok.status, ok.text).toBe(201);
  });
});

// Addendum 6 @ e4210369: asRow turns only refusals into copy_row. A forced 40001 (a superuser trigger that raises it on one marked row's INSERT,
// planted after the source holds that row) is a fault, not a refusal: the route takes its generic 500 path and nothing commits.
describe('Addendum 6: a fault inside the copy is not copy_row', () => {
  it('a 40001 raised while a source row is made: 500, not copy_row, no entity, membership or account written [red if: asRow maps every error to copy_row]', async () => {
    const owner = signedIn(db);
    const id = await source(owner);
    const MARK = `Fault row ${id.slice(0, 8)}`;
    const assets = val(`SELECT id FROM public.ledger_account WHERE entity_id = '${id}' AND system_key = 'assets'`);
    const add = await api('POST', `/api/v1/entities/${id}/accounts`, { handle: owner.handle, body: { parentId: assets, name: MARK } });
    expect(add.status, add.text).toBe(201);
    const fn = `qa_fault_${id.slice(0, 8)}`;
    must(`CREATE FUNCTION public.${fn}() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
        IF NEW.name = '${MARK}' AND NEW.entity_id <> '${id}' THEN RAISE EXCEPTION 'qa forced serialization failure' USING ERRCODE = '40001'; END IF; RETURN NEW; END $f$;
      CREATE TRIGGER ${fn} BEFORE INSERT ON public.ledger_account FOR EACH ROW EXECUTE FUNCTION public.${fn}();`, db);
    try {
      await api('GET', '/api/v1/entities', { handle: owner.handle }); // the caller's own Person exists before the count
      const before = counts();
      const r = await create(owner.handle, { copyFrom: id });
      expect(r.status, r.text).toBe(500);
      expect(r.text).not.toContain('copy_row');
      expect(r.text).not.toContain(MARK);
      expect(counts()).toEqual(before);
    } finally {
      must(`DROP TRIGGER ${fn} ON public.ledger_account; DROP FUNCTION public.${fn}();`, db);
    }
  });
});

describe('W6: the copy\'s log line', () => {
  it('entity.created carries entity_id and outcome ok; the log holds no source account name and no `dropped` key [red if: a source row name or a dropped list is logged]', async () => {
    const owner = signedIn(db);
    const id = await source(owner);
    const SECRET = 'Zanzibar yacht mooring';
    const assets = val(`SELECT id FROM public.ledger_account WHERE entity_id = '${id}' AND system_key = 'assets'`);
    const add = await api('POST', `/api/v1/entities/${id}/accounts`, { handle: owner.handle, body: { parentId: assets, name: SECRET } });
    expect(add.status, add.text).toBe(201);
    clearLog();
    const r = await create(owner.handle, { copyFrom: id });
    expect(r.status, r.text).toBe(201);
    const made = logLines().filter((l) => l.event === 'entity.created');
    expect(made.map((l) => [l.entity_id, l.outcome])).toEqual([[r.body.id, 'ok']]);
    // Addendum 5 @ 23a182c9: the line counts the copy as `count` = categories + others (a schema field, so nothing is dropped)
    expect(made[0]!.count).toBe((r.body.categories as number) + (r.body.others as number));
    expect(rawLog()).not.toContain(SECRET);
    expect(rawLog()).not.toContain('Trustee fees');
    for (const l of logLines()) expect(Object.keys(l), l.event).not.toContain('dropped');
  });
});

describe('the other two copy refusals at the route (Addendum 1 §1: 422)', () => {
  it('copy_too_large: 422 {code, cap: 500}, nothing written [red if: another status or body, or a partial entity]', async () => {
    const owner = signedIn(db);
    const id = await source(owner);
    const assets = val(`SELECT id FROM public.ledger_account WHERE entity_id = '${id}' AND system_key = 'assets'`);
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${id}', '1000-' || lpad(i::text, 3, '0'), 'Cap asset ' || translate(lpad(i::text, 3, '0'), '0123456789', 'abcdefghij'), 'asset', 'debit', 'USD', '${assets}'
      FROM generate_series(1, 501) i`, db);
    const before = counts();
    const r = await create(owner.handle, { copyFrom: id });
    expect([r.status, r.body, r.headers.get('cache-control')]).toEqual([422, { code: 'copy_too_large', cap: 500 }, 'no-store']);
    expect(counts()).toEqual(before);
  });
  it('copy_row: 422 {code, number, name, reason} naming the source row (Addendum 1: 1605 made non-contra → bad_number), nothing written [red if: another status or body, or a partial entity]', async () => {
    const owner = signedIn(db);
    const made = await create(owner.handle, { chartTemplate: 'corporation' }, tplName('Route Corp'), 'business', 'business_c_corp');
    expect(made.status, made.text).toBe(201);
    // Superuser fixture standing for editAccount's flip (POLY-215; tested at the ledger in chart-copy.test.ts): the same row state.
    must(`UPDATE public.ledger_account SET contra = false, normal_side = 'debit' WHERE entity_id = '${made.body.id}' AND number = '1605'`, db);
    const before = counts();
    const r = await create(owner.handle, { copyFrom: made.body.id });
    expect([r.status, r.body, r.headers.get('cache-control')]).toEqual([422, { code: 'copy_row', number: '1605', name: 'Accumulated depreciation', reason: 'bad_number' }, 'no-store']);
    expect(counts()).toEqual(before);
  });
});
