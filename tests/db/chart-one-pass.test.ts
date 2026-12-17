// POLY-244 (the lead's plan, item 5): the chart read's manager-only checks share the balances' one pass over journal_line.
// (1) Counted from the plans, never from wall time: rows read over all loops on journal_line, summed over every statement chartTree sends, at
//     most 1.5 x the entity's own lines, for a manager and for a viewer (process/cairn/reviews/POLY-244/test-seam.md item 5). Before this
//     issue a manager's chart read every line twice (the balances, then the balance-held check) plus a probe per account.
// (2) The same answers: every field the manager-only checks feed (canDeactivate through balance-held, canRemove through "used", contraLock
//     through "has lines") equals, row by row, what an SQL oracle written here from the rules gives on a seeded book. The seed holds each case
//     apart: a parent whose children cancel, an account whose lines sum to zero, accounts referenced only by a draft line, a rule or a
//     provider category map, an account with a future-dated line only (all time, not as of today), and an empty one.
// The reads run as the routes run them: the POLY-238 settings first, then chartTree, in one transaction as the caller.
// Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entityReadSettings } from '../../packages/db/src/index.ts';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { plantCategory } from './helpers/chart';
import { utcToday } from './helpers/manual';
import { asUser, count, handDraft, one, raw, rowsOf, type User, type World } from './helpers/posting';
import { recordPage, scansOf } from './helpers/page-reads';
import { must } from './helpers/sql';

/** journal_line rows read over all loops, summed over chartTree's statements, as a multiple of the entity's own lines. */
export const ONE_PASS = 1.5;
const ENTRIES = 1_200;

let db: string;
let w: World;
let L: any;
const acc: Record<string, string> = {};
let ownLines = 0;

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  L = await import('../../packages/ledger/src/index.ts');
  w = await fedWorld(db);
  const today = utcToday(db);
  const under = (parent: string, n: string, name: string, cls = 'asset', side = 'debit') =>
    one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      VALUES ('${w.e}', '${n}', '${name}', '${cls}', '${side}', 'USD', '${parent}') RETURNING id`);
  const assets = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets'`);
  acc.holdings = under(assets, '1700', 'Holdings');
  acc.left = under(acc.holdings, '1710', 'Left box');
  acc.right = under(acc.holdings, '1720', 'Right box');
  acc.even = under(assets, '1730', 'Even box');
  acc.later = under(assets, '1740', 'Later box');
  acc.empty = under(assets, '1750', 'Empty box');
  acc.busy = under(assets, '1760', 'Busy box');
  acc.drafted = plantCategory(db, w.e, 'living_expense', 'Drafted only', 'not_deductible');
  acc.ruled = plantCategory(db, w.e, 'living_expense', 'Ruled only', 'not_deductible');
  acc.mapped = plantCategory(db, w.e, 'living_expense', 'Mapped only', 'not_deductible');
  const tomorrow = utcToday(db, 1);
  const pair = (debit: string, credit: string, amount: string, date = today, description = 'qa chart') =>
    ({ entityId: w.e, postingDate: date, description, sourceRef: 'manual', lines: [
      { accountId: debit, currency: 'USD', nativeAmount: amount, baseAmount: amount }, { accountId: credit, currency: 'USD', nativeAmount: `-${amount}`, baseAmount: `-${amount}` }] });
  await asUser(w.manager, (_q, tx) => L.postEntries(tx, [
    pair(acc.left!, acc.right!, '100.00'), // the children cancel: each holds a balance, Holdings does not
    pair(acc.even!, acc.busy!, '50.00'), pair(acc.busy!, acc.even!, '50.00'), // Even box has lines and sums to zero
    pair(acc.later!, acc.busy!, '10.00', tomorrow), // Later box: a line after today only
  ]));
  // the bulk: Busy box against the income and expense categories, so the book's own lines are many against the accounts
  for (let b = 0; b < ENTRIES; b += 400) {
    const es = [];
    for (let i = b; i < b + 400; i++) es.push(i % 2 ? pair(acc.busy!, w.income, `${(i % 97) + 1}.00`) : pair(w.expenses, acc.busy!, `${(i % 89) + 1}.00`));
    await asUser(w.manager, (_q, tx) => L.postEntries(tx, es));
  }
  // referenced without a journal line: a draft line, a rule's offset, a provider category map
  const r = raw(w, { amount: '-7.00', payee: 'qa chart draft' });
  await asUser(w.owner, async (q) => {
    const d = await handDraft(q, w, r);
    await q(`INSERT INTO public.draft_line (draft_id, entity_id, line_no, account_id, side, amount) VALUES ($1, $2, 1, $3, 'debit', 7)`, [d, w.e, acc.drafted]);
    await q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', 'qa chart rule', $2, $3)`, [w.e, acc.ruled, r.id]);
    await q(`INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ($1, 'fake', 'QA_CHART_MAP', $2)`, [w.e, acc.mapped]);
  });
  ownLines = count(db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${w.e}'`);
}, 600_000);
afterAll(async () => { await disconnect(); });

const chartAs = (u: User) => asUser(u, async (_q, tx) => { await entityReadSettings(tx); return L.chartTree(tx, w.e); });

/** The oracle, as the superuser, from the rules: all time, any line, the account and everything below it. */
function oracle(): { held: Set<string>; used: Set<string>; lined: Set<string> } {
  const ids = (sql: string) => new Set(rowsOf(db, sql).map((x) => x[0]!));
  const held = ids(`WITH RECURSIVE below(root, id) AS (
      SELECT id, id FROM public.ledger_account WHERE entity_id = '${w.e}'
      UNION ALL SELECT b.root, c.id FROM below b JOIN public.ledger_account c ON c.parent_id = b.id)
    SELECT b.root FROM below b JOIN public.journal_line l ON l.account_id = b.id GROUP BY b.root HAVING sum(l.base_amount) <> 0`);
  const lined = ids(`SELECT DISTINCT account_id FROM public.journal_line WHERE entity_id = '${w.e}'`);
  const used = ids(`SELECT account_id FROM public.journal_line WHERE entity_id = '${w.e}' UNION SELECT account_id FROM public.draft_line WHERE entity_id = '${w.e}' AND account_id IS NOT NULL
    UNION SELECT offset_account_id FROM public.rule WHERE entity_id = '${w.e}' UNION SELECT account_id FROM public.provider_category_map WHERE entity_id = '${w.e}'`);
  return { held, used, lined };
}

describe('POLY-244 item 5: the chart read', () => {
  it('the seed holds each case apart  [red if: the fixture no longer exercises a check]', () => {
    const o = oracle();
    expect(ownLines, 'own lines').toBeGreaterThanOrEqual(2 * ENTRIES);
    expect([o.held.has(acc.left!), o.held.has(acc.right!), o.held.has(acc.holdings!)], 'children cancel').toEqual([true, true, false]);
    expect([o.lined.has(acc.even!), o.held.has(acc.even!)], 'Even box: lines summing to zero').toEqual([true, false]);
    expect([o.lined.has(acc.later!), o.held.has(acc.later!)], 'Later box: a future line holds a balance').toEqual([true, true]);
    for (const k of ['drafted', 'ruled', 'mapped']) expect([o.used.has(acc[k]!), o.lined.has(acc[k]!)], k).toEqual([true, false]);
    expect([o.used.has(acc.empty!), o.lined.has(acc.empty!), o.held.has(acc.empty!)], 'Empty box').toEqual([false, false, false]);
  });

  it('a manager\'s chart: canDeactivate, canRemove and contraLock equal the oracle\'s, row by row  [red if: the shared pass changes an answer]', async () => {
    const o = oracle();
    const tree = await chartAs(w.manager);
    expect(tree.canEdit).toBe(true);
    const rows = tree.accounts as any[];
    const parentOf = new Map(rows.map((r) => [r.id, r]));
    const got = rows.map((r) => ({ number: r.number, canDeactivate: r.canDeactivate, canRemove: r.canRemove, contraLock: r.contraLock }));
    const want = rows.map((r) => {
      const own = r.systemKey === null && r.custodial === null;
      const kids = rows.filter((c) => c.parentId === r.id);
      const category = r.class === 'income' || r.class === 'expense';
      return {
        number: r.number,
        canDeactivate: own && !r.inactive && !kids.some((c) => !c.inactive) && (category || !o.held.has(r.id)),
        canRemove: own && kids.length === 0 && !o.used.has(r.id),
        contraLock: !own ? null : r.parentId !== null && parentOf.get(r.parentId)?.contra ? 'parent' : o.lined.has(r.id) ? 'entries' : kids.length ? 'children' : null,
      };
    });
    expect(got).toEqual(want);
    // and the cases the seed set apart answer as they should, so the oracle is not agreeing with a wrong read by accident
    const by = (id: string) => got.find((g) => g.number === rows.find((r) => r.id === id).number)!;
    expect([by(acc.holdings!).canDeactivate, by(acc.left!).canDeactivate, by(acc.even!).canDeactivate, by(acc.later!).canDeactivate]).toEqual([false, false, true, false]);
    expect([by(acc.drafted!).canRemove, by(acc.ruled!).canRemove, by(acc.mapped!).canRemove, by(acc.empty!).canRemove, by(acc.even!).canRemove]).toEqual([false, false, false, true, false]);
    expect([by(acc.even!).contraLock, by(acc.empty!).contraLock, by(acc.holdings!).contraLock]).toEqual(['entries', null, 'children']);
  }, 120_000);

  it('a viewer\'s chart answers none of the manager-only fields  [red if: the shared pass leaks a manager\'s answer to a viewer]', async () => {
    const tree = await chartAs(w.viewer);
    expect(tree.canEdit).toBe(false);
    for (const r of tree.accounts as any[]) expect([r.number, r.canDeactivate, r.canRemove, r.contraLock], r.number).toEqual([r.number, false, false, null]);
  }, 120_000);

  // As loaded (no statistics) and then after ANALYZE: on the parent's 100,000-line book the two manager-only EXISTS checks read 2,100,306
  // lines each once analyzed, against none as loaded (process/cairn/reviews/POLY-244/diag/parent-lines-noav/times.json). In this order.
  it.each([['manager', 'as loaded'], ['viewer', 'as loaded'], ['manager', 'analyzed'], ['viewer', 'analyzed']] as const)(`a %s's chart (%s) reads journal_line at most ${ONE_PASS} x the entity's own lines, over every statement and loop  [red if: a manager-only check makes its own pass over journal_line]`, async (who, state) => {
    if (state === 'analyzed') must('ANALYZE public.journal_entry; ANALYZE public.journal_line; ANALYZE public.ledger_account; ANALYZE public.draft_line; ANALYZE public.rule; ANALYZE public.provider_category_map', db);
    const { result, stmts } = await recordPage(() => chartAs(w[who]), { explain: true });
    expect((result as any).accounts.length).toBeGreaterThan(20);
    const per = stmts.filter((s) => s.plan).map((s) => ({ site: s.site, read: scansOf(s.plan).filter((n) => n.relation === 'journal_line').reduce((n, x) => n + x.read, 0) }));
    const total = per.reduce((n, x) => n + x.read, 0);
    expect(total, `journal_line rows read: ${JSON.stringify(per.filter((x) => x.read > 0))}, own ${ownLines}`).toBeLessThanOrEqual(ONE_PASS * ownLines);
    expect(total, 'the balances read the lines once').toBeGreaterThanOrEqual(ownLines);
  }, 120_000);
});
