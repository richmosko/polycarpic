// POLY-243d: the guards one level down, on a database at the head of the chain (ruling.md K2-K5, K8, addendum 1; security-ruling.md
// SC7, SC12-SC15). Security cases are paired: each first re-applies the old body the ruling names (0054 postable, 0063 shape, 0061 move
// plan; helpers/reshape withBody) and shows the fault is real (the write is ACCEPTED), then asserts the migrated body refuses it with
// the ruled SQLSTATE and text. Every refusal has a passing control. Fixtures: helpers/posting world() (a bare Trust, four users).
// Red until 0067: the shape preconditions (the 7990 child's root is Expenses) fail first.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, refusal, refused } from './helpers/web-api';
import { must } from './helpers/pg';
import { openSuper, runAs, expectRefused } from './helpers/ledger';
import { acct } from './helpers/chart';
import { plantBypass } from './helpers/account';
import { asUser, handPost, raw, world, type User, type World } from './helpers/posting';
import { RLS, T, planSql, moveSql, refusedWith, rowsOk } from './helpers/move';
import { SIG, bodyFrom, expectFiveRoots, liveDef, postableWithoutExpenses, prosrcMd5, triggersOf, withBody } from './helpers/reshape';

let db: string;
let L: any;
const md5s: Record<string, string> = {};
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  L = await import('../../packages/ledger/src/index.ts');
  for (const [k, s] of Object.entries(SIG)) md5s[k] = prosrcMd5(db, s);
}, 120_000);
afterAll(async () => {
  try {
    // Every plant restored: the bodies are the migrated ones and both ledger guards are ALWAYS.
    for (const [k, s] of Object.entries(SIG)) expect(prosrcMd5(db, s), `${k} body restored`).toBe(md5s[k]);
    expect(triggersOf(db).filter(([n, m]) => ['ledger_account_30_shape', 'ledger_account_40_parent_lock'].includes(n!) && m !== 'A')).toEqual([]);
    expect(must(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgname IN (${SIBLINGS.map(([, g]) => `'${g}'`).join(', ')}) AND tgenabled <> 'A'`, db).rows, 'siblings armed').toEqual([]);
  } finally { await disconnect(); }
});

const one = (sql: string): string => must(sql, db).rows[0]![0]!;
const NO_POST = (a: string) => `journal line posts to account ${a}, which takes no postings`;
const OLD_POSTABLE = () => bodyFrom('0054', 'journal_line_postable');
const OLD_SHAPE = () => bodyFrom('0063', 'ledger_account_shape');
const OLD_PLAN = () => bodyFrom('0061', 'ledger_account_move_plan');
type E = { code: string; message: string } | null;
const errOf = (x: any): E => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message) });
/** A refusal with its origin (SC13 amended): the PL/pgSQL context names the function that raised; `stage` says the statement, not COMMIT, raised. */
type W = { code: string; message: string; where: string; stage: 'insert' | 'commit' } | null;
const whereOf = (x: any, stage: 'insert' | 'commit'): W => ({ code: String(x?.code ?? x?.cause?.code ?? ''), message: String(x?.cause?.message ?? x?.message), where: String(x?.where ?? x?.cause?.where ?? ''), stage });
const POSTABLE_WHERE = /PL\/pgSQL function app\.journal_line_postable\(\)/;
/**
 * SC13.4 (a) and (b): one line on `a` in a rolled-back superuser transaction (a session marker for `u`), with only the named siblings off
 * (journal_line_13_manual for a manual entry, journal_entry_40_import for an import one), then the siblings read 'A' again. Null = accepted.
 */
async function lineAlone(u: User, e: string, a: string, src: 'manual' | 'import'): Promise<W> {
  const sib: [string, string] = src === 'manual' ? ['journal_line', 'journal_line_13_manual'] : ['journal_entry', 'journal_entry_40_import'];
  const s = await openSuper(db, u.id);
  let out: W = null;
  try {
    await s.q(`ALTER TABLE public.${sib[0]} DISABLE TRIGGER ${sib[1]}`);
    const id = (await s.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'qa 243 alone', $2) RETURNING id`, [e, src]))[0].id;
    try { await s.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, e, a]); } catch (x) { out = whereOf(x, 'insert'); }
  } finally { await s.end(); } // ROLLBACK: nothing is kept, the DISABLE included
  expect(must(`SELECT tgenabled FROM pg_trigger WHERE tgname = '${sib[1]}'`, db).rows, `${sib[1]} armed after the call`).toEqual([['A']]);
  return out;
}
/** SC13.4 (c): the product path with every guard on, as poly_app; the refusal with its origin and stage. */
const pairW = (u: User, e: string, a: string, b: string): Promise<W> => {
  let stage: 'insert' | 'commit' = 'insert';
  return asUser(u, async (q) => {
    const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'qa 243', 'manual') RETURNING id`, [e]))[0].id;
    await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, e, a]);
    await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 2, $3, 'USD', -1, -1)`, [id, e, b]);
    stage = 'commit';
  }).then(() => null, (x) => whereOf(x, stage));
};
const refusedByPostable = (x: W, a: string) => {
  expect(x, 'refused').not.toBeNull();
  expect({ code: x!.code, message: x!.message, stage: x!.stage }).toEqual({ code: '23514', message: NO_POST(a), stage: 'insert' });
  expect(x!.where, 'raised by journal_line_postable').toMatch(POSTABLE_WHERE);
};
/** The key of the topmost ancestor of an account (superuser). */
const rootKey = (a: string) => one(`WITH RECURSIVE up AS (SELECT id, parent_id, system_key FROM public.ledger_account WHERE id = '${a}'
  UNION ALL SELECT p.id, p.parent_id, p.system_key FROM public.ledger_account p JOIN up ON p.id = up.parent_id) SELECT coalesce(system_key, '') FROM up WHERE parent_id IS NULL`);
/** One manual entry as `u`: +1 on `a`, -1 on `b`. Resolves to null or the refusal. */
const pair = (u: User, e: string, a: string, b: string): Promise<E> => asUser(u, async (q) => {
  const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'qa 243', 'manual') RETURNING id`, [e]))[0].id;
  await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, e, a]);
  await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 2, $3, 'USD', -1, -1)`, [id, e, b]);
  return id as string;
}).then(() => null, errOf);
/** SC13.5's fixture only (an old line on the 7990 child, committed): the hand-entry pair that also reads a manual line's tax tag. */
const SIBLINGS = [['journal_line', 'journal_line_13_manual'], ['journal_entry', 'journal_entry_45_manual']] as const;
/**
 * `fn` with the siblings off, so the old line can be written as old data was. Off and on in their own statements, outside `fn`'s transaction
 * (ALTER TABLE refuses while trigger events are pending, 55006); back ON ALWAYS in `finally`, and the file's afterAll reads every one as 'A'.
 */
async function alone<T>(fn: () => Promise<T>): Promise<T> {
  must(SIBLINGS.map(([t, g]) => `ALTER TABLE public.${t} DISABLE TRIGGER ${g};`).join('\n'), db);
  try { return await fn(); } finally { must(SIBLINGS.map(([t, g]) => `ALTER TABLE public.${t} ENABLE ALWAYS TRIGGER ${g};`).join('\n'), db); }
}
/** 7990 legacy_expenses under the living group, with an untagged child and grandchild, as real old data holds (planted past the shape guard). */
function legacyTree(w: World): { legacy: string; child: string; grand: string } {
  const legacy = must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, system_key)
    VALUES ('${w.e}', '7990', 'Uncategorized expenses', 'expense', 'debit', 'USD', '${acct(db, w.e, 'living_expense').id}', 'legacy_expenses') RETURNING id`, db).rows[0]![0]!;
  const child = plantBypass(db, w.e, { number: '7990-001', parent: legacy, cls: 'expense', name: 'Old groceries' });
  const grand = plantBypass(db, w.e, { number: '7990-001-001', parent: child, cls: 'expense', name: 'Old snacks' });
  return { legacy, child, grand };
}
/** A raw INSERT as poly_app in `u`'s session; resolves to the new id or the refusal. */
const insApp = (u: User, e: string, o: { number: string; parent: string; tag?: string; cls?: string }): Promise<string | E> => asUser(u, async (q) => {
  const cls = o.cls ?? 'expense';
  return (await q(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id${o.tag ? ', tax_tag' : ''})
    VALUES ($1, $2, $3, $4, $5, 'USD', $6${o.tag ? ', $7' : ''}) RETURNING id`, [e, o.number, `qa ${o.number}`, cls, cls === 'income' ? 'credit' : 'debit', o.parent, ...(o.tag ? [o.tag] : [])]))[0].id as string;
}).then((id) => id, errOf);
const isE = (x: unknown): x is { code: string; message: string } => typeof x === 'object' && x !== null && 'code' in x;
const addRoute = (u: User, e: string, body: object) => api('POST', `/api/v1/entities/${e}/accounts`, { handle: u.handle, body });

// ---------------------------------------------------------------------------------------------------------------- SC13 / SC12 / K3
describe('SC13: postability one level down (journal_line_postable)', () => {
  // The fixture reaches the fault only if the reshape is there: the root of every expense account is Expenses.
  it('precondition: in a new entity the 7990 child and grandchild have Expenses as their root (K1)', async () => {
    const w = await world(db);
    const t = legacyTree(w);
    expect(rootKey(t.child)).toBe('expenses');
    expect(rootKey(t.grand)).toBe('expenses');
  });
  // SC13 amended (security-ruling @ 633dd77e7), qa's three-run form: (a) the old body accepts the line with only the named sibling off,
  // inside a rolled-back transaction; (b) 0067's body refuses it there, raised by journal_line_postable at the INSERT; (c) the product path
  // with every guard on is refused by journal_line_postable first (it sorts before journal_line_13_manual).
  it('SC13: journal_line_12_postable and journal_line_13_manual are both on journal_line, BEFORE INSERT, and 12 sorts first', () => {
    expect(must(`SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.journal_line'::regclass AND tgname IN ('journal_line_12_postable', 'journal_line_13_manual')
      AND (tgtype & 2) <> 0 AND (tgtype & 4) <> 0 ORDER BY tgname COLLATE "C"`, db).rows.map((x) => x[0])).toEqual(['journal_line_12_postable', 'journal_line_13_manual']);
  });
  it.each(['child', 'grand'] as const)('SC13.1/2: a manual line on the untagged 7990 %s: (a) accepted under 0054\'s body, (b) refused by journal_line_postable under 0067\'s, (c) the product path refused by it first', async (which) => {
    const w = await world(db);
    const t = legacyTree(w);
    const a = t[which];
    expect(await withBody(db, SIG.postable, OLD_POSTABLE(), () => lineAlone(w.manager, w.e, a, 'manual')), '(a) plant').toBeNull();
    refusedByPostable(await lineAlone(w.manager, w.e, a, 'manual'), a);
    refusedByPostable(await pairW(w.manager, w.e, a, w.suspense), a);
  });
  it('SC13.3: an import line on the 7990 child: (a) accepted under the plant, (b) refused by journal_line_postable, (c) the import product path (handPost) refused by it at the line', async () => {
    const w = await world(db);
    const t = legacyTree(w);
    expect(await withBody(db, SIG.postable, OLD_POSTABLE(), () => lineAlone(w.manager, w.e, t.child, 'import')), '(a) plant').toBeNull();
    refusedByPostable(await lineAlone(w.manager, w.e, t.child, 'import'), t.child);
    const r = raw(w, { amount: '-9.00' });
    const c = await handPost(w, w.manager, [r], [{ account: w.cash, amount: r.amount }, { account: t.child, amount: '9.00' }]).then(() => null, (x) => whereOf(x, 'insert'));
    expect(c && { code: c.code, message: c.message }).toEqual({ code: '23514', message: NO_POST(t.child) });
    expect(c!.where, '(c) raised by journal_line_postable, not check_import_entry').toMatch(POSTABLE_WHERE);
  });
  // SC12 (addendum 1): `expenses` in the set. An untagged account placed straight under Expenses past both guards is refused; without `expenses` it posts.
  it('SC13.4: an untagged account directly under Expenses (planted past both guards): (a) accepted with expenses out of the set, (b) refused by journal_line_postable with it, (c) the product path too', async () => {
    const w = await world(db);
    const x = must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_40_parent_lock;
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${w.e}', '5000-001', 'QA stray', 'expense', 'debit', 'USD', '${acct(db, w.e, 'expenses').id}') RETURNING id;
      ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock; COMMIT;`, db).rows[0]![0]!;
    expect(await withBody(db, SIG.postable, postableWithoutExpenses(db), () => lineAlone(w.manager, w.e, x, 'manual')), '(a) plant').toBeNull();
    refusedByPostable(await lineAlone(w.manager, w.e, x, 'manual'), x);
    refusedByPostable(await pairW(w.manager, w.e, x, w.suspense), x);
  });
  // Controls (green under plant and fix): the reversal exemption, tagged categories in each group and in Income, an untagged asset.
  it('SC13.5: a reversal of an old line on the 7990 child commits', async () => {
    const w = await world(db);
    const t = legacyTree(w);
    // The old line is written the way old data was: postable trigger on 0054's body, siblings off.
    const original = await withBody(db, SIG.postable, OLD_POSTABLE(), () => alone(() => asUser(w.manager, async (q) => {
      const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'qa 243 old', 'manual') RETURNING id`, [w.e]))[0].id as string;
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, w.e, t.child]);
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 2, $3, 'USD', -1, -1)`, [id, w.e, w.suspense]);
      return id;
    })));
    const r: any = await asUser(w.manager, (_q, tx) => L.correctEntry(tx, original, null));
    expect(r.reversal.reversesEntryId).toBe(original);
  });
  it.each([['investment_expense', 'investment_expense'], ['deductible_expense', 'charitable'], ['living_expense', 'not_deductible'], ['income', 'ordinary_income']])(
    'SC13.5: a tagged category under %s takes a line', async (g, tag) => {
      const w = await world(db);
      const c = await addRoute(w.manager, w.e, { parentId: acct(db, w.e, g).id, name: `QA ${g}`, taxTag: tag });
      expect(c.status, c.text).toBe(201);
      expect(await pair(w.manager, w.e, c.body.id, w.suspense)).toBeNull();
    });
  it('SC13.5: an untagged asset account takes a line', async () => {
    const w = await world(db);
    const h: string = await asUser(w.owner, (_q, tx) => L.createOtherAsset(tx, w.e, 'QA house'));
    expect(await pair(w.manager, w.e, h, w.suspense)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------- SC14 / K2 / K5
describe('SC14: the other readers walk to the group, not the root', () => {
  // Mutant: 0063's root read in R3 ("under a category group needs a tax tag" never fires once the root is Expenses).
  it.each([['investment_expense', '5010-001'], ['deductible_expense', '6000-001'], ['living_expense', '7000-001']])(
    'R3: an untagged poly_app insert under %s is ACCEPTED under 0063\'s shape body and refused 23514 "needs a tax tag" under 0067\'s', async (g, n) => {
      const w = await world(db);
      const parent = acct(db, w.e, g).id;
      const planted = await withBody(db, SIG.shape, OLD_SHAPE(), () => insApp(w.manager, w.e, { number: n, parent }));
      expect(isE(planted) ? planted : 'accepted', 'plant: the old body lets it in').toBe('accepted');
      const x = await insApp(w.manager, w.e, { number: n.replace('-001', '-002'), parent });
      expect(isE(x) && x.code).toBe('23514');
      expect(isE(x) && x.message).toMatch(/^ledger account .+ under a category group needs a tax tag$/);
    });
  it.each(['investment_expense', 'deductible_expense', 'living_expense'])('R3 through the route: an untagged add under %s is 422 bad_tag; with its tag it is 201', async (g) => {
    const w = await world(db);
    const r = await addRoute(w.manager, w.e, { parentId: acct(db, w.e, g).id, name: 'QA untagged' });
    expect(refusal(r)).toEqual(refused(422, 'bad_tag'));
    const tag = { investment_expense: 'investment_expense', deductible_expense: 'charitable', living_expense: 'not_deductible' }[g]!;
    expect((await addRoute(w.manager, w.e, { parentId: acct(db, w.e, g).id, name: 'QA tagged', taxTag: tag })).status).toBe(201);
  });
  it('R3 for every other inserter: the superuser\'s untagged insert under 6000 is refused with the same text', async () => {
    const w = await world(db);
    const r = runAs(db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${w.e}', '6000-001', 'qa', 'expense', 'debit', 'USD', '${acct(db, w.e, 'deductible_expense').id}');`);
    expectRefused(r, '23514', /^ledger account .+ under a category group needs a tax tag$/, 'superuser R3');
  });
  // Mutant: R4 reads the root (every tag then "does not belong", or every tag fits anywhere).
  it('R4: a tag of another group under 5010 is refused "does not belong to its group"; its own group\'s tag is accepted', async () => {
    const w = await world(db);
    const parent = acct(db, w.e, 'investment_expense').id;
    const x = await insApp(w.manager, w.e, { number: '5100', parent, tag: 'not_deductible' });
    expect(isE(x) && x.code).toBe('23514');
    expect(isE(x) && x.message).toMatch(/^ledger account .+ tax tag not_deductible does not belong to its group$/);
    expect(isE(await insApp(w.manager, w.e, { number: '5150', parent, tag: 'investment_expense' }))).toBe(false);
  });
  // Mutant: M6 and the shape move branch read the root; an untagged 7990 child then moves into a group with no tax treatment.
  it('M6: moving the untagged 7990 child under 6000 is ACCEPTED under 0061/0063\'s bodies and refused "needs a tax tag" under 0067\'s', async () => {
    const w = await world(db);
    const t = legacyTree(w);
    const g = acct(db, w.e, 'deductible_expense').id;
    const planted = await withBody(db, SIG.plan, OLD_PLAN(), () => withBody(db, SIG.shape, OLD_SHAPE(), async () => {
      const pl = await planSql(w.manager, w.e, t.grand, g);
      return Array.isArray(pl) ? moveSql(w.manager, w.e, t.grand, g, pl.map((r) => r.to_number)) : pl;
    }));
    expect(Array.isArray(planted) ? 'accepted' : planted, 'plant: the old bodies let the move through').toBe('accepted');
    refusedWith(await planSql(w.manager, w.e, t.child, g), '23514', T.needsTag(t.child));
  });
  // K5: the investment block is the group's first digit x 1000 (5050..5950), not 5010 + 50; the fallback is 5010-NNN.
  it('K5: categories under 5010 take 5050, 5100, ... 5950, then 5010-001; a child of 5050 takes 5051; 6000 still starts at 6050', async () => {
    const w = await world(db);
    const g = acct(db, w.e, 'investment_expense').id;
    const got: string[] = [];
    for (let i = 0; i < 20; i++) {
      const r = await addRoute(w.manager, w.e, { parentId: g, name: `QA inv ${String.fromCharCode(97 + i)}`, taxTag: 'investment_expense' });
      expect(r.status, r.text).toBe(201);
      got.push(r.body.number);
    }
    expect(got).toEqual([...Array.from({ length: 19 }, (_, i) => String(5050 + 50 * i)), '5010-001']);
    const first = one(`SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND number = '5050'`);
    const kid = await addRoute(w.manager, w.e, { parentId: first, name: 'QA inv kid', taxTag: 'investment_expense' });
    expect(kid.body.number).toBe('5051');
    const d = await addRoute(w.manager, w.e, { parentId: acct(db, w.e, 'deductible_expense').id, name: 'QA gift', taxTag: 'charitable' });
    expect(d.body.number).toBe('6050');
  });
  // The shape body checks P7 for poly_app inserts (row-policy text) and for the move writer (P7 text); a superuser INSERT is not number-checked.
  it('K5/P7 at the database: 5060 under 5010 does not fit (poly_app: 42501 row-policy text); 5100 does', async () => {
    const w = await world(db);
    const g = acct(db, w.e, 'investment_expense').id;
    expect(await insApp(w.manager, w.e, { number: '5060', parent: g, tag: 'investment_expense' })).toEqual({ code: '42501', message: RLS });
    expect(isE(await insApp(w.manager, w.e, { number: '5100', parent: g, tag: 'investment_expense' }))).toBe(false);
  });
  it('K5 move: a child category moved up under 5010 is planned into the 5000 block (5100 after 5050)', async () => {
    const w = await world(db);
    const g = acct(db, w.e, 'investment_expense').id;
    const a = await addRoute(w.manager, w.e, { parentId: g, name: 'QA a', taxTag: 'investment_expense' });
    const k = await addRoute(w.manager, w.e, { parentId: a.body.id, name: 'QA a kid', taxTag: 'investment_expense' });
    expect(rowsOk(await planSql(w.manager, w.e, k.body.id, g)).map((r) => r.to_number)).toEqual(['5100']);
  });
});

// ---------------------------------------------------------------------------------------------------------------- SC15 / K4 / K8
describe('SC15: nothing new under Expenses, both ways', () => {
  const SIT = (p: string) => new RegExp(`^ledger account .+ cannot sit under account ${p}$`);
  it('(a) an untagged add directly under Expenses: the route answers 422 bad_parent; a poly_app insert is refused 23514 "cannot sit under"', async () => {
    const w = await world(db);
    const ex = acct(db, w.e, 'expenses').id;
    const r = await addRoute(w.manager, w.e, { parentId: ex, name: 'QA stray' });
    expect(refusal(r)).toEqual(refused(422, 'bad_parent'));
    const x = await insApp(w.manager, w.e, { number: '5000-001', parent: ex });
    expect(isE(x) && x.code).toBe('23514');
    expect(isE(x) && x.message).toMatch(SIT(ex));
  });
  it('(b) moving the untagged 7990 child under Expenses is refused 23514 with M4\'s text', async () => {
    const w = await world(db);
    const t = legacyTree(w);
    const ex = acct(db, w.e, 'expenses').id;
    refusedWith(await planSql(w.manager, w.e, t.child, ex), '23514', T.badParent(t.child, ex));
    refusedWith(await moveSql(w.manager, w.e, t.child, ex, ['5050']), '23514', T.badParent(t.child, ex));
  });
  it('(c) a tagged add under Expenses is refused 23514 "cannot sit under" (R5 before R4)', async () => {
    const w = await world(db);
    const ex = acct(db, w.e, 'expenses').id;
    const x = await insApp(w.manager, w.e, { number: '5000-002', parent: ex, tag: 'investment_expense' });
    expect(isE(x) && x.code).toBe('23514');
    expect(isE(x) && x.message).toMatch(SIT(ex));
  });
  it('(d) an insert as poly_journal and as the superuser with no system key is refused 23514 "cannot sit under"', async () => {
    const w = await world(db);
    const ex = acct(db, w.e, 'expenses').id;
    const s = await openSuper(db, w.manager.id);
    let jr: E = null;
    try {
      await s.q('SET LOCAL ROLE poly_journal');
      await s.q(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ($1, '5000-003', 'qa', 'expense', 'debit', 'USD', $2)`, [w.e, ex]);
    } catch (e: any) { jr = { code: String(e.code), message: String(e.message) }; } finally { await s.end(); }
    expect(jr?.code, 'poly_journal is refused').toMatch(/^(23514|42501)$/);
    if (jr?.code === '23514') expect(jr.message).toMatch(SIT(ex));
    expectRefused(runAs(db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${w.e}', '5000-004', 'qa', 'expense', 'debit', 'USD', '${ex}');`), '23514', SIT(ex), 'superuser');
  });
  it('only the three group keys are excepted: a superuser row keyed legacy_expenses directly under Expenses is refused "cannot sit under"', async () => {
    const w = await world(db);
    const ex = acct(db, w.e, 'expenses').id;
    expectRefused(runAs(db, null, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, system_key) VALUES ('${w.e}', '5000-005', 'qa', 'expense', 'debit', 'USD', '${ex}', 'legacy_expenses');`), '23514', SIT(ex), 'legacy key');
  });
  // K8 + SC15: the seed of every type still inserts the three groups under Expenses (the system-key exception holds).
  it.each([['person', 'individual', undefined], ['household', 'parent_joint_filers', undefined], ['trust', 'trust_grantor', undefined], ['business', 'business_c_corp', undefined], ['holding', 'parent_pass_through', undefined], ['business', 'business_c_corp', 'bare']])(
    'K8: a new %s entity (%s, template %s) seeds five roots with the groups under Expenses', async (type, cls, tpl) => {
      const w = await world(db);
      const r = await api('POST', '/api/v1/entities', { handle: w.owner.handle, body: { name: `QA 243 ${type} ${tpl ?? ''}`.trim(), type, ...(cls ? { taxClassification: cls } : {}), ...(tpl ? { chartTemplate: tpl } : {}) } });
      expect(r.status, r.text).toBe(201);
      expectFiveRoots(db, r.body.id, `${type}/${tpl ?? 'default'}`);
    });
});

// ---------------------------------------------------------------------------------------------------------------- SC7
describe('SC7: the windows are shut on the real catalog', () => {
  it('SC7.1-3: a re-parent of the investment group to 6000: poly_app 42501; poly_journal meets the shape guard 23514 "is a system or custodial account; it cannot be moved"; past it, the parent lock 23514 with its text, rolled back, 30_shape ALWAYS after', async () => {
    const w = await world(db);
    const inv = acct(db, w.e, 'investment_expense').id;
    const to = acct(db, w.e, 'deductible_expense').id;
    const app = await asUser(w.manager, (q) => q(`UPDATE public.ledger_account SET parent_id = $2 WHERE id = $1`, [inv, to])).then(() => null, errOf);
    expect(app).toEqual({ code: '42501', message: 'permission denied for table ledger_account' });
    const s = await openSuper(db, w.manager.id);
    let j: E = null;
    try { await s.q(`SELECT set_config('app.moved_account', $1, true)`, [inv]); await s.q('SET LOCAL ROLE poly_journal'); await s.q(`UPDATE public.ledger_account SET parent_id = $2 WHERE id = $1`, [inv, to]); } catch (e: any) { j = errOf(e); } finally { await s.end(); }
    expect(j).toEqual({ code: '23514', message: T.notEditable(inv) });
    const s2 = await openSuper(db, w.manager.id);
    let l: E = null;
    try { await s2.q('ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape'); await s2.q(`UPDATE public.ledger_account SET parent_id = $2 WHERE id = $1`, [inv, to]); } catch (e: any) { l = errOf(e); } finally { await s2.end(); }
    expect(l).toEqual({ code: '23514', message: T.systemLock(inv) });
    // SC7.3: the refusal rolled the DISABLE back with it.
    expect(triggersOf(db).find(([n]) => n === 'ledger_account_30_shape')).toEqual(['ledger_account_30_shape', 'A']);
    expect(acct(db, w.e, 'investment_expense').parentId).toBe(acct(db, w.e, 'expenses').id);
  });
  it('SC7.4: a renumber of Expenses as poly_journal is refused 42501 with the shape guard\'s row-policy text (a root); the move definer refuses the group as not editable', async () => {
    const w = await world(db);
    const ex = acct(db, w.e, 'expenses').id;
    const s = await openSuper(db, w.manager.id);
    let j: E = null;
    let where = '';
    try { await s.q('SET LOCAL ROLE poly_journal'); await s.q(`UPDATE public.ledger_account SET number = '5900' WHERE id = $1`, [ex]); } catch (e: any) { j = errOf(e); where = String(e.where ?? ''); } finally { await s.end(); }
    // The UPDATE branch refuses a root (parent_id NULL) with the row-policy text before the "outside a move" check (0063 order, unchanged);
    // err.where tells the trigger's 42501 apart from a grant refusal's.
    expect(j).toEqual({ code: '42501', message: RLS });
    expect(where).toMatch(/PL\/pgSQL function app\.ledger_account_shape\(\)/);
    refusedWith(await planSql(w.manager, w.e, acct(db, w.e, 'investment_expense').id, acct(db, w.e, 'deductible_expense').id), '23514', T.notEditable(acct(db, w.e, 'investment_expense').id));
    expect(acct(db, w.e, 'expenses').number).toBe('5000');
  });
  it('the live bodies are 0067\'s, not a leftover plant (they differ from 0054, 0063 and 0061)', () => {
    expect(liveDef(db, SIG.postable)).not.toContain('WHERE u.parent_id IS NULL;\n      v_bad := coalesce(v_root IN');
    expect(prosrcMd5(db, SIG.postable)).toBe(md5s.postable);
  });
});
