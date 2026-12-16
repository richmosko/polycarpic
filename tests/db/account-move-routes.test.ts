// POLY-212d: the move routes through the real hooks and database (ruling.md @ 58b9e544 §6, §7; §10 R1 (HTTP), D1, N4's preview, N5, L1, T1, F1;
// seceng SC3, SC4, SC10, SC12). Status and code come from §6's table, never from the build; every refusal sits beside a passing case.
//   GET  /api/v1/entities/{id}/accounts/{accountId}/move-preview?parentId=   200 MovePreview | refusal
//   POST /api/v1/entities/{id}/accounts/{accountId}/move  { parentId, expect } 200 { rows } | refusal
// Fixtures name the 'bare' template (helpers/posting world). Red until the build: the routes answer 500 on the seam.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/pg';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import { world, type User, type World } from './helpers/posting';
import { lockOnly, seatAs } from './helpers/locked';
import { plant } from './helpers/account';
import { chartRows, hand, keyId, rowOf } from './helpers/move';

let db: string;
let L: any;
beforeAll(async () => { db = cloneMigrated(); connect(db); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(() => disconnect());

const base = (e: string, a: string) => `/api/v1/entities/${e}/accounts/${a}`;
const preview = (u: User | null, e: string, a: string, parentId?: string) =>
  api('GET', `${base(e, a)}/move-preview${parentId === undefined ? '' : `?parentId=${encodeURIComponent(parentId)}`}`, { handle: u?.handle });
const move = (u: User | null, e: string, a: string, body: unknown) => api('POST', `${base(e, a)}/move`, { handle: u?.handle, body });
/** Preview, then Save with its expect (the dialog's two steps). */
async function previewAndMove(u: User, e: string, a: string, parentId: string) {
  const p = await preview(u, e, a, parentId);
  expect(p.status, p.text).toBe(200);
  return move(u, e, a, { parentId, expect: p.body.expect });
}
const tag = (w: World, parent: string, number: string, t: string) => hand(w, parent, number, { cls: 'expense', tag: t });
const NOT_FOUND = refused(404, 'not_found');

describe('the preview\'s 200 body (§6) and the move\'s', () => {
  // Mutants: a row missing; names from another place; expect not in plan order; nature drawn when nothing changes.
  it('a subtree moved under a P-NNN parent: account, from, to, every row in plan order, nature null, expect = the rows\' to; Save answers { rows } and writes them', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001', { name: 'Target T' });
    const a = hand(w, keyId(w, 'assets'), '1000-002', { name: 'Boat' });
    const k = hand(w, a, '1000-002-001', { name: 'Boat trailer' });
    const p = await preview(w.manager, w.e, a, t);
    expect(p.status, p.text).toBe(200);
    expect(p.body).toEqual({
      account: { id: a, number: '1000-002', name: 'Boat' },
      from: { id: keyId(w, 'assets'), number: '1000', name: rowOf(db, keyId(w, 'assets')).name },
      to: { id: t, number: '1000-001', name: 'Target T' },
      rows: [{ id: a, name: 'Boat', depth: 0, from: '1000-002', to: '1000-001-001' }, { id: k, name: 'Boat trailer', depth: 1, from: '1000-002-001', to: '1000-001-001-001' }],
      nature: null,
      expect: ['1000-001-001', '1000-001-001-001'],
    });
    const m = await move(w.manager, w.e, a, { parentId: t, expect: p.body.expect });
    expect(m.status, m.text).toBe(200);
    expect(m.body).toEqual({ rows: p.body.rows });
    expect([rowOf(db, a).number, rowOf(db, k).number]).toEqual(['1000-001-001', '1000-001-001-001']);
  });
  // Q4's notice: nature is non-null exactly when the moved account's Allocation class changes.
  it.each([
    ['into a nature parent', 'assets', null, 'alternative', 'alternative'],
    ['out of one', 'alternative', 'alternative', 'assets', null],
    ['between two', 'alternative', 'alternative', 'cash', 'cash'],
  ] as const)('nature %s: { from, to }', async (_l, fromKey, fromNature, toKey, toNature) => {
    const w = await world(db);
    const n = fromKey === 'assets' ? '1000-001' : '1400-001';
    const a = hand(w, keyId(w, fromKey), n, fromNature ? { nature: fromNature } : {});
    const p = await preview(w.manager, w.e, a, keyId(w, toKey));
    expect(p.status, p.text).toBe(200);
    expect(p.body.nature).toEqual({ from: fromNature, to: toNature });
  });
  it('nature null between two places with the same nature (alternative -> a hand account under alternative)', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'alternative'), '1400-001', { nature: 'alternative' });
    const a = hand(w, keyId(w, 'alternative'), '1400-002', { nature: 'alternative' });
    const p = await preview(w.manager, w.e, a, t);
    expect(p.status, p.text).toBe(200);
    expect(p.body.nature).toBeNull();
  });
});

describe('R1 over HTTP: one code per refusal, the preview and the move alike, nothing written', () => {
  /** The preview and the move both answer (status, code) with no-store, and the chart is unchanged. */
  const both = async (w: World, u: User, e: string, a: string, p: string, status: number, code: string) => {
    const before = chartRows(db, w.e);
    expect(refusal(await preview(u, e, a, p)), 'preview').toEqual(refused(status, code));
    expect(refusal(await move(u, e, a, { parentId: p, expect: ['1000-999'] })), 'move').toEqual(refused(status, code));
    expect(chartRows(db, w.e)).toEqual(before);
  };
  it('422 not_editable (a system row, a custodial sub-account); a hand account moves (200)', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    await both(w, w.manager, w.e, keyId(w, 'cash'), t, 422, 'not_editable');
    await both(w, w.manager, w.e, w.cash, t, 422, 'not_editable');
    expect((await previewAndMove(w.manager, w.e, hand(w, keyId(w, 'assets'), '1000-002'), t)).status).toBe(200);
  });
  it('422 same_parent, cycle, bad_parent, wrong_class, bad_tag, contra_parent', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    const k = hand(w, h, '1000-001-001');
    const c = hand(w, keyId(w, 'assets'), '1000-005', { contra: true });
    await both(w, w.manager, w.e, h, keyId(w, 'assets'), 422, 'same_parent');
    await both(w, w.manager, w.e, h, k, 422, 'cycle');
    await both(w, w.manager, w.e, h, keyId(w, 'suspense'), 422, 'bad_parent');
    await both(w, w.manager, w.e, h, w.cash, 422, 'bad_parent');
    await both(w, w.manager, w.e, h, keyId(w, 'liabilities'), 422, 'wrong_class');
    await both(w, w.manager, w.e, w.expenses, keyId(w, 'deductible_expense'), 422, 'bad_tag');
    await both(w, w.manager, w.e, h, c, 422, 'contra_parent');
  });
  it('422 range_full and too_deep', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    hand(w, t, '1000-001-999');
    const p2 = hand(w, t, '1000-001-001');
    const p3 = hand(w, p2, '1000-001-001-001');
    const p4 = hand(w, p3, '1000-001-001-001-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    await both(w, w.manager, w.e, h, t, 422, 'range_full');
    await both(w, w.manager, w.e, h, p4, 422, 'too_deep');
    expect((await previewAndMove(w.manager, w.e, h, p3)).status).toBe(200);
  });
  // N3 at the route: a second move takes the number between preview and Save.
  it('409 preview_stale: Save with the old expect after another move took the number; nothing written; the redrawn preview saves', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h2 = hand(w, keyId(w, 'assets'), '1000-002');
    const h3 = hand(w, keyId(w, 'assets'), '1000-003');
    const old = await preview(w.manager, w.e, h2, t);
    expect((await previewAndMove(w.manager, w.e, h3, t)).status).toBe(200);
    const before = chartRows(db, w.e);
    expect(refusal(await move(w.manager, w.e, h2, { parentId: t, expect: old.body.expect }))).toEqual(refused(409, 'preview_stale'));
    expect(chartRows(db, w.e)).toEqual(before);
    expect((await previewAndMove(w.manager, w.e, h2, t)).status).toBe(200);
    expect(rowOf(db, h2).number).toBe('1000-001-002');
  });
  // D1: the preview's own name check (case differs), and the move's 23505; a clash added between preview and Save.
  it('409 duplicate: the preview refuses a target with a same-named child (case differs); Save meets the 23505; a clash added after the preview too', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    hand(w, t, '1000-001-001', { name: 'boat' });
    const a = hand(w, keyId(w, 'assets'), '1000-002', { name: 'Boat' });
    expect(refusal(await preview(w.manager, w.e, a, t))).toEqual(refused(409, 'duplicate'));
    expect(refusal(await move(w.manager, w.e, a, { parentId: t, expect: ['1000-001-002'] }))).toEqual(refused(409, 'duplicate'));
    const t2 = hand(w, keyId(w, 'assets'), '1000-003');
    const other = hand(w, t2, '1000-003-001', { name: 'Skiff' });
    const p = await preview(w.manager, w.e, a, t2);
    expect(p.status, p.text).toBe(200);
    // A rename, not an add: an added child would change the plan's numbers and answer preview_stale first.
    must(`UPDATE public.ledger_account SET name = 'BOAT' WHERE id = '${other}'`, db);
    const before = chartRows(db, w.e);
    expect(refusal(await move(w.manager, w.e, a, { parentId: t2, expect: p.body.expect }))).toEqual(refused(409, 'duplicate'));
    expect(chartRows(db, w.e)).toEqual(before);
  });
  // N5 / SC12: a planted 23505 on the number key (a test-only BEFORE UPDATE trigger inserts the number first) answers preview_stale, not 500.
  it('N5: a number clash on ledger_account_entity_id_number_key answers 409 preview_stale, nothing written', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const p = await preview(w.manager, w.e, a, t);
    must(`CREATE FUNCTION app.qa212_clash() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $q$ BEGIN
        IF NEW.id = '${a}' THEN
          INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES (NEW.entity_id, NEW.number, 'qa212 clash', NEW.class, NEW.normal_side, NEW.currency, NEW.parent_id);
        END IF;
        RETURN NEW; END $q$;
      CREATE TRIGGER ledger_account_29_qa212_clash BEFORE UPDATE OF number ON public.ledger_account FOR EACH ROW EXECUTE FUNCTION app.qa212_clash();
      ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_29_qa212_clash;`, db);
    const before = chartRows(db, w.e);
    try {
      expect(refusal(await move(w.manager, w.e, a, { parentId: t, expect: p.body.expect }))).toEqual(refused(409, 'preview_stale'));
    } finally {
      must(`DROP TRIGGER IF EXISTS ledger_account_29_qa212_clash ON public.ledger_account; DROP FUNCTION IF EXISTS app.qa212_clash();`, db);
    }
    expect(chartRows(db, w.e)).toEqual(before);
  });
  // busy: 40P01 and 40001 answer 409 busy (planted: a test-only trigger raises each code during the move's write).
  it.each(['40P01', '40001'])('busy: a %s raised under the move answers 409 busy, nothing written', async (state) => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const a = hand(w, keyId(w, 'assets'), '1000-002');
    const p = await preview(w.manager, w.e, a, t);
    must(`CREATE FUNCTION app.qa212_busy() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $q$ BEGIN
        IF NEW.id = '${a}' THEN RAISE EXCEPTION 'qa212 planted' USING ERRCODE = '${state}'; END IF; RETURN NEW; END $q$;
      CREATE TRIGGER ledger_account_29_qa212_busy BEFORE UPDATE OF number ON public.ledger_account FOR EACH ROW EXECUTE FUNCTION app.qa212_busy();
      ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_29_qa212_busy;`, db);
    try {
      expect(refusal(await move(w.manager, w.e, a, { parentId: t, expect: p.body.expect }))).toEqual(refused(409, 'busy'));
    } finally {
      must(`DROP TRIGGER IF EXISTS ledger_account_29_qa212_busy ON public.ledger_account; DROP FUNCTION IF EXISTS app.qa212_busy();`, db);
    }
    expect(rowOf(db, a).number).toBe('1000-002');
  });

  // not_found: one byte-equal 404. SC3/SC4: the foreign cases by a caller who manages both entities; a locked seat; malformed ids.
  it('404 not_found is byte-equal across a viewer, a non-member, a locked seat, foreign account, foreign target (manager of both) and malformed ids, for preview and move', async () => {
    const w = await world(db);
    const o = await world(db);
    seatAs(db, o.e, w.manager.id, 'manager');
    const locked = signedIn(db, { name: `Lou Locked-${Math.random().toString(36).slice(2, 6)}` });
    seatAs(db, w.e, locked.id, 'manager');
    lockOnly(db, locked.id);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const theirs = hand(o, keyId(o, 'assets'), '1000-001');
    const cases: [string, User | null, string, string, string][] = [
      ['viewer', w.viewer, w.e, h, t], ['non-member', w.outsider, w.e, h, t], ['locked seat', locked, w.e, h, t],
      ['foreign account', w.manager, w.e, theirs, t], ['foreign target', w.manager, w.e, h, theirs],
      ['foreign target of another class', w.manager, w.e, h, keyId(o, 'liabilities')], ['foreign group target', w.manager, w.e, w.expenses, keyId(o, 'deductible_expense')],
      ['malformed entity', w.manager, 'not-a-uuid', h, t], ['malformed account', w.manager, w.e, 'not-a-uuid', t], ['malformed parent', w.manager, w.e, h, 'not-a-uuid'],
      ['unknown account', w.manager, w.e, '00000000-0000-4000-8000-000000000000', t],
    ];
    const texts = new Set<string>();
    for (const [label, u, e, a, p] of cases) {
      const pr = await preview(u, e, a, p);
      const mv = await move(u, e, a, { parentId: p, expect: ['1000-001-001'] });
      expect(refusal(pr), `${label} preview`).toEqual(NOT_FOUND);
      expect(refusal(mv), `${label} move`).toEqual(NOT_FOUND);
      texts.add(pr.text);
      texts.add(mv.text);
    }
    expect(texts.size).toBe(1);
    expect(rowOf(db, h).parent).toBe(keyId(w, 'assets'));
    expect(rowOf(db, theirs).parent).toBe(keyId(o, 'assets'));
    expect((await previewAndMove(w.manager, w.e, h, t)).status).toBe(200);
  });
});

describe('400 invalid: the body (§6, Addendum 1 item 5)', () => {
  // Mutants: expect uncapped; items uncapped; an empty item taken; parentId a number taken.
  const BODIES: [string, (t: string) => unknown][] = [
    ['parentId missing', () => ({ expect: ['1000-001-001'] })],
    ['parentId a number', () => ({ parentId: 7, expect: ['1000-001-001'] })],
    ['expect missing', (t) => ({ parentId: t })],
    ['expect a string', (t) => ({ parentId: t, expect: '1000-001-001' })],
    ['expect empty', (t) => ({ parentId: t, expect: [] })],
    ['expect of 501 items', (t) => ({ parentId: t, expect: Array.from({ length: 501 }, (_, i) => `1000-001-${String((i % 999) + 1).padStart(3, '0')}`) })],
    ['an item of 21 characters', (t) => ({ parentId: t, expect: ['1000-001-001-001-0011'] })],
    ['an empty item', (t) => ({ parentId: t, expect: [''] })],
    ['an item not a string', (t) => ({ parentId: t, expect: [1000] })],
  ];
  it.each(BODIES)('%s -> 400 invalid; nothing written', async (_l, body) => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    expect(refusal(await move(w.manager, w.e, h, body(t)))).toEqual(refused(400, 'invalid'));
    expect(rowOf(db, h).parent).toBe(keyId(w, 'assets'));
  });
  it('500 items of 20 characters are not invalid (the cap is inclusive: the answer is the move\'s own, here preview_stale)', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    const r = await move(w.manager, w.e, h, { parentId: t, expect: Array.from({ length: 500 }, (_, i) => `1000-001-001-001-${String(i + 1).padStart(3, '0')}`) });
    expect(refusal(r)).toEqual(refused(409, 'preview_stale'));
  });
  it('a preview with no parentId -> 400 invalid', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-002');
    expect(refusal(await preview(w.manager, w.e, h))).toEqual(refused(400, 'invalid'));
  });
});

describe('L1 / SC10 over HTTP: 500 accounts pass, 501 are move_too_large', () => {
  const subtree = (w: World, top: string, n: number) => {
    const h = hand(w, keyId(w, 'assets'), top);
    must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT '${w.e}', '${top}-' || lpad(g::text, 3, '0'), 'qa212 bulk ' || g, 'asset', 'debit', 'USD', '${h}' FROM generate_series(1, ${n - 1}) g`, db);
    return h;
  };
  it('500: the preview lists 500 rows and Save moves them', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = subtree(w, '1000-002', 500);
    const p = await preview(w.manager, w.e, h, t);
    expect(p.status, p.text).toBe(200);
    expect(p.body.rows).toHaveLength(500);
    const m = await move(w.manager, w.e, h, { parentId: t, expect: p.body.expect });
    expect(m.status, m.text).toBe(200);
  });
  // Plant (L1): the cap removed -> the preview answers 200.
  // The 422 code is move_too_large (ruling correction after the freeze); too_many stays the rate limit's 429.
  it('501: the preview and the move answer 422 move_too_large; nothing written', async () => {
    const w = await world(db);
    const t = hand(w, keyId(w, 'assets'), '1000-001');
    const h = subtree(w, '1000-002', 501);
    const before = chartRows(db, w.e);
    expect(refusal(await preview(w.manager, w.e, h, t))).toEqual(refused(422, 'move_too_large'));
    expect(refusal(await move(w.manager, w.e, h, { parentId: t, expect: ['1000-001-001'] }))).toEqual(refused(422, 'move_too_large'));
    expect(chartRows(db, w.e)).toEqual(before);
  });
});

describe('T1: the hints agree with the preview', () => {
  const tree = async (u: User, e: string) => { const r = await api('GET', `/api/v1/entities/${e}/chart`, { handle: u.handle }); expect(r.status, r.text).toBe(200); return r.body; };
  const CODE: Record<string, [number, string]> = {
    same_parent: [422, 'same_parent'], cycle: [422, 'cycle'], custodial: [422, 'bad_parent'], kept: [422, 'bad_parent'], legacy: [422, 'bad_parent'],
    inactive: [422, 'bad_parent'], wrong_class: [422, 'wrong_class'], bad_tag: [422, 'bad_tag'], contra_parent: [422, 'contra_parent'], duplicate: [409, 'duplicate'],
  };
  // Mutant: canMove true on a system or custodial row, or for a viewer.
  it('canMove: a manager sees true exactly on rows with no system key and no custodial account (inactive included); a viewer sees false everywhere', async () => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${h}'`, db);
    const keys = new Map(chartRows(db, w.e).map((r) => [r.id, r.key]));
    const custodial = new Set(must(`SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND custodial_account_id IS NOT NULL`, db).rows.map((r) => r[0]));
    const m = await tree(w.manager, w.e);
    for (const r of m.accounts) expect(r.canMove, r.number).toBe(keys.get(r.id) === null && !custodial.has(r.id));
    expect(m.accounts.find((r: any) => r.id === h).canMove).toBe(true);
    for (const r of (await tree(w.viewer, w.e)).accounts) expect(r.canMove, r.number).toBe(false);
  });
  // Mutants: a target offered that the preview refuses; a target left out that the preview admits; a reason whose code differs from the preview's.
  it.each([['a hand asset'], ['a category'], ['a contra asset'], ['an inactive asset']])('moveTargets for %s: every row offered previews 200; every row left out is refused with its reason\'s code', async (which) => {
    const w = await world(db);
    // the chart every reason can be met in
    const legacy = plant(db, w.e, { number: '7990', parent: keyId(w, 'living_expense'), cls: 'expense', key: 'legacy_expenses' });
    tag(w, legacy, '7990-001', 'not_deductible');
    const c = hand(w, keyId(w, 'assets'), '1000-005', { contra: true });
    const off = hand(w, keyId(w, 'assets'), '1000-006');
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${off}'`, db);
    tag(w, keyId(w, 'living_expense'), '7100', 'not_deductible');
    const a = which === 'a category' ? w.expenses
      : which === 'a contra asset' ? hand(w, keyId(w, 'assets'), '1000-002', { contra: true, name: 'qa212 t1' })
      : hand(w, keyId(w, 'assets'), '1000-002', { name: 'qa212 t1' });
    if (which === 'an inactive asset') must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${a}'`, db);
    hand(w, a === w.expenses ? keyId(w, 'assets') : a, a === w.expenses ? '1000-007' : '1000-002-001', a === w.expenses ? {} : { contra: which === 'a contra asset' });
    hand(w, c, '1000-005-001', { contra: true, name: rowOf(db, a).name }); // a same-named child under the contra row: duplicate for a contra mover
    const mt = L.moveTargets(await tree(w.manager, w.e), a);
    const all = chartRows(db, w.e).filter((r) => r.id !== a).map((r) => r.id).sort();
    expect([...mt.offered, ...mt.left.map((x: any) => x.id)].sort(), 'every row but the account, once').toEqual(all);
    for (const id of mt.offered) {
      const p = await preview(w.manager, w.e, a, id);
      expect(p.status, `offered ${rowOf(db, id).number}: ${p.text}`).toBe(200);
    }
    for (const { id, reason } of mt.left) {
      const p = await preview(w.manager, w.e, a, id);
      expect(refusal(p), `left ${rowOf(db, id).number} (${reason})`).toEqual(refused(...CODE[reason]!));
    }
    expect(mt.offered.length).toBeGreaterThan(0);
  }, 120_000);
});

describe('F1 over HTTP: Add under a 20-character number', () => {
  // Mutant: the add route maps too_deep to nothing (a 500), or the length check missing (the insert fails the column: a 500).
  it('POST …/accounts under a 20-character parent -> 422 too_deep; under a 16-character parent -> 201', async () => {
    const w = await world(db);
    const p1 = hand(w, keyId(w, 'assets'), '1000-001');
    const p2 = hand(w, p1, '1000-001-001');
    const p3 = hand(w, p2, '1000-001-001-001');
    const p4 = hand(w, p3, '1000-001-001-001-001');
    expect(refusal(await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: p4, name: 'qa212 too deep' } }))).toEqual(refused(422, 'too_deep'));
    const ok = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: p3, name: 'qa212 deep ok' } });
    expect(ok.status, ok.text).toBe(201);
  });
});

describe('S11 over HTTP: the move and its preview count against the `account` bucket (60 a minute per account)', () => {
  // Mutant: either route drops its limit('account') call; the 61st request is then 422, not 429.
  /** 61 same_parent refusals by one manager inside one fixed minute window: the first 60 answer 422, the 61st 429 too_many. */
  const sixtyOne = async (send: (w: World, h: string) => ReturnType<typeof api>) => {
    const w = await world(db);
    const h = hand(w, keyId(w, 'assets'), '1000-001');
    const answers: Awaited<ReturnType<typeof api>>[] = [];
    // the windows are fixed epoch minutes: Date is held 1 s into the next minute, so every request shares one window (PR #247: G10 crossed a minute)
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime((Math.floor(Date.now() / 60_000) + 1) * 60_000 + 1_000);
      for (let i = 0; i < 61; i++) answers.push(await send(w, h));
    } finally { vi.useRealTimers(); }
    const statuses = answers.map((r) => r.status);
    expect(statuses.slice(0, 60).every((s) => s === 422), statuses.join(',')).toBe(true);
    expect(refusal(answers[60]!)).toEqual(refused(429, 'too_many'));
  };
  it('the 61st move-preview of a minute by one account is 429 too_many', async () => {
    await sixtyOne((w, h) => preview(w.manager, w.e, h, keyId(w, 'assets')));
  });
  it('the 61st move of a minute by one account is 429 too_many', async () => {
    await sixtyOne((w, h) => move(w.manager, w.e, h, { parentId: keyId(w, 'assets'), expect: ['1000-999'] }));
  });
});
