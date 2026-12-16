// POLY-209d: the chooser's three reads through the real hooks and routes (helpers/web-api.ts) on a real database (ruling §2 reads; the lead's
// gap list): GET /api/v1/entities/chart-templates, GET /api/v1/entities/chart-templates/{key}, GET /api/v1/entities/{id}/copy-preview.
// copy-preview reads another entity's accounts, so it refuses every source the caller may not copy with the copy's one answer (T4, W5's form).
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { lockOnly } from './helpers/locked';
import { must } from './helpers/pg';
import { tplName } from './helpers/chart-templates';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(async () => { await disconnect(); });

const MISSING = '00000000-0000-4000-8000-00000000c0de';
const val = (sql: string) => must(sql, db).rows[0]![0]!;
const rowsOf = (sql: string) => must(sql, db).rows;
const seat = (entity: string, user: string, role: 'viewer' | 'manager') => must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${entity}', '${user}', '${role}')`, db);
type Row = { number: string; name: string; depth: number; class: string; contra: boolean; taxTag: string | null; system: boolean };

/** A Trust made by `owner` through the route. */
async function trust(owner: { handle: string }): Promise<string> {
  const r = await api('POST', '/api/v1/entities', { handle: owner.handle, body: { name: tplName('Preview Src'), type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'trust' } });
  expect(r.status, r.text).toBe(201);
  return r.body.id as string;
}

describe('every read refuses without a session', () => {
  it.each([
    '/api/v1/entities/chart-templates',
    '/api/v1/entities/chart-templates/trust',
    `/api/v1/entities/${MISSING}/copy-preview`,
  ])('GET %s: 401 unauthenticated [red if: the route answers a caller with no session]', async (path) => {
    expect(refusal(await api('GET', path))).toEqual(refused(401, 'unauthenticated'));
  });
});

describe('GET chart-templates: the four templates and the caller\'s copy sources', () => {
  it('the four keys in order with their counts; a source the caller manages is listed, one they only view is not [red if: a viewer\'s entity is offered]', async () => {
    const owner = signedIn(db);
    const viewer = signedIn(db);
    const mine = await trust(owner);
    const viewed = await trust(viewer);
    seat(viewed, owner.id, 'viewer');
    const r = await api('GET', '/api/v1/entities/chart-templates', { handle: owner.handle });
    expect(r.status, r.text).toBe(200);
    expect(r.body.templates.map((t: { key: string; categories: number; others: number }) => [t.key, t.categories, t.others]))
      .toEqual([['person', 71, 0], ['trust', 49, 6], ['corporation', 64, 6], ['bare', 0, 0]]);
    const ids = r.body.sources.map((s: { id: string }) => s.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(viewed);
  });
});

describe('GET chart-templates/{key}: each built-in key answers its rows', () => {
  let u: ReturnType<typeof signedIn>;
  beforeAll(() => { u = signedIn(db); });
  it.each([['person', 71, 0], ['trust', 49, 6], ['corporation', 64, 6], ['bare', 0, 0]] as const)(
    '%s: 200, its own rows counted %i/%i, the base rows marked system, number order [red if: a key answers another\'s rows, or the counts differ from the template]',
    async (key, categories, others) => {
      const r = await api('GET', `/api/v1/entities/chart-templates/${key}`, { handle: u.handle });
      expect(r.status, r.text).toBe(200);
      const rows = r.body.rows as Row[];
      expect([r.body.categories, r.body.others]).toEqual([categories, others]);
      expect(rows.filter((x) => !x.system).length).toBe(categories + others);
      const baseCount = Number(val(`SELECT count(*) FROM public.chart_template_account WHERE template_key = 'base'`));
      expect(rows.filter((x) => x.system).length).toBe(baseCount);
      expect(rows.map((x) => x.number)).toEqual([...rows.map((x) => x.number)].sort());
      // the template's group names: Corporation's label row names 5000; every other key keeps base's name
      const g5000 = rows.find((x) => x.number === '5000')!;
      const baseName = val(`SELECT name FROM public.chart_template_account WHERE template_key = 'base' AND number = '5000'`);
      expect(g5000.name).toBe(key === 'corporation' ? 'Operating expenses' : baseName);
    });
  // Route form (unruled detail): the key is checked by the params schema, and anything else is 404 not_found.
  it.each(['base', 'nope', 'TRUST'])('%s: 404 not_found [red if: base or an unknown key answers rows]', async (key) => {
    expect(refusal(await api('GET', `/api/v1/entities/chart-templates/${key}`, { handle: u.handle }))).toEqual(refused(404, 'not_found'));
  });
});

describe('GET {id}/copy-preview: only a source the caller may copy answers', () => {
  let owner: ReturnType<typeof signedIn>;
  let caller: ReturnType<typeof signedIn>;
  beforeAll(() => { owner = signedIn(db); caller = signedIn(db); });

  // The same five cases as the copy (chart-copy-routes T4): a viewer passes a has_role(…, 'viewer') check; a locked seat passes a membership
  // check that skips has_role; a purged entity passes a check that skips purged_at; a missing id is the only case a naive build gets right.
  const cases: [string, () => Promise<{ id: string; who: { handle: string } }>][] = [
    ['a missing id', async () => ({ id: MISSING, who: caller })],
    ['a non-member', async () => ({ id: await trust(owner), who: caller })],
    ['a viewer', async () => { const id = await trust(owner); seat(id, caller.id, 'viewer'); return { id, who: caller }; }],
    ['a locked seat (manager, no second step)', async () => {
      const locked = signedIn(db);
      const id = await trust(owner);
      seat(id, locked.id, 'manager');
      lockOnly(db, locked.id);
      return { id, who: locked };
    }],
    ['a purged source the caller managed', async () => {
      const id = await trust(owner);
      seat(id, caller.id, 'manager');
      must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${id}'`, db);
      return { id, who: caller };
    }],
  ];
  it('all five answer 404 {"code":"copy_source"}, no-store, byte-equal, and leak no account name [red if: the check is membership only, or absent, or one case differs by a byte]', async () => {
    const answers: { label: string; status: number; text: string; cache: string | null }[] = [];
    for (const [label, setUp] of cases) {
      const { id, who } = await setUp();
      const r = await api('GET', `/api/v1/entities/${id}/copy-preview`, { handle: who.handle });
      answers.push({ label, status: r.status, text: r.text, cache: r.headers.get('cache-control') });
      expect(refusal(r), label).toEqual(refused(404, 'copy_source'));
      expect(r.text, label).not.toContain('Trustee fees');
    }
    for (const a of answers) expect([a.status, a.text, a.cache], a.label).toEqual([answers[0]!.status, answers[0]!.text, answers[0]!.cache]);
  });
  it('a non-uuid id is the same 404 copy_source [red if: it is a 400 or a 500]', async () => {
    expect(refusal(await api('GET', '/api/v1/entities/not-a-uuid/copy-preview', { handle: caller.handle }))).toEqual(refused(404, 'copy_source'));
  });

  it('a manager gets exactly the copyable rows: no custodial, inactive or non-base system row; base rows marked system [red if: a row the copy skips is shown as copied]', async () => {
    const id = await trust(owner);
    seat(id, caller.id, 'manager');
    // a hand category under 5200, one made inactive, and a custodial account under cash (superuser plants)
    const p5200 = val(`SELECT id FROM public.ledger_account WHERE entity_id = '${id}' AND number = '5200'`);
    const add = await api('POST', `/api/v1/entities/${id}/accounts`, { handle: owner.handle, body: { parentId: p5200, name: 'Preview stipend' } });
    expect(add.status, add.text).toBe(201);
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE entity_id = '${id}' AND number = '5210'`, db);
    const cust = val(`INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${id}', 'Preview checking', 'Bank Q', 'checking') RETURNING id`);
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, custodial_account_id, nature_class)
      SELECT entity_id, '1000-777', 'Preview checking', 'asset', 'debit', 'USD', id, '${cust}', 'cash' FROM public.ledger_account WHERE entity_id = '${id}' AND system_key = 'cash'`, db);

    const r = await api('GET', `/api/v1/entities/${id}/copy-preview`, { handle: caller.handle });
    expect(r.status, r.text).toBe(200);
    const rows = r.body.rows as Row[];
    // the copyable rows, read independently: no system key, not custodial, active (a fresh Trust holds no legacy subtree)
    expect(val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${id}' AND system_key = 'legacy_expenses'`)).toBe('0');
    const want = rowsOf(`SELECT number FROM public.ledger_account WHERE entity_id = '${id}' AND system_key IS NULL AND custodial_account_id IS NULL AND inactive_at IS NULL ORDER BY number COLLATE "C"`).map((x) => x[0]);
    expect(rows.filter((x) => !x.system).map((x) => x.number).sort()).toEqual(want);
    expect(want).toContain(val(`SELECT number FROM public.ledger_account WHERE entity_id = '${id}' AND name = 'Preview stipend'`));
    const numbers = rows.map((x) => x.number);
    expect(numbers).not.toContain('5210');
    expect(numbers).not.toContain('1000-777');
    expect(r.text).not.toContain('Preview checking');
    // system rows: exactly base's numbers (no custodial or other system-keyed row of the source)
    const base = rowsOf(`SELECT number FROM public.chart_template_account WHERE template_key = 'base' ORDER BY number COLLATE "C"`).map((x) => x[0]);
    expect(rows.filter((x) => x.system).map((x) => x.number).sort()).toEqual(base);
    expect([r.body.categories, r.body.others]).toEqual([50 - 1, 6]); // Trust 49/6, +1 hand category, -1 inactive
  });
});
