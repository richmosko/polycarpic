// POLY-206d: the books gl.spec.ts drives, and the ones the General Ledger screenshots are shot against (one fixture for both, the lead's word).
// `Register Trust` (bare) is the review owner's; the review viewer is a viewer of it. `Register Empty Trust` (bare) has nothing posted. The
// accounts and entries go through @poly/ledger in the owner's session. Three rows are superuser statements, because the app refuses
// what they plant: the reversal dated across 1 January (the app reverses only on the original's own date), and G12's canary account name
// and bidi-carrying description and memo.
// Names are letters only: a digit run in a name trips the name warning.
//
// Worked figures at the default asOf (today). An income or expense account counts today's year only, so the entries that must fall in it
// are dated from the run's UTC year Y (POLY-321): 1 January of Y, the one day of the year that is never after today. Every other date is
// fixed, on or before 2026-05-30.
//   2025-06-01  O     opening Petty cash 1000.00 (Opening balance equity)
//   2025-11-15  W25   Petty cash Dr 300.00 / Wages Cr 300.00                        (a prior-year income line)
//   Y-1 12-15   G25   Groceries Dr 80.00 / Petty cash Cr 80.00, reversed by
//   Y 01-01     R25   its reversal (hand-dated)                                       (a pair reversed across 1 January)
//   2025-12-20  U25   Boat upkeep Dr 2500.00 / Petty cash Cr 2500.00                  (last year's loss: retained earnings negative)
//   2026-01-02  K     opening Register Checking 2500.00 (a custodial account)
//   2026-01-05  S     opening Sailboat 45000.00
//   2026-02-01  D     Boat upkeep Dr 6000.00 / Accumulated depreciation Cr 6000.00    (the contra, under Sailboat)
//   2026-02-15  H     Old hobby Dr 30.00 / Petty cash Cr 30.00; Old hobby then made inactive (an inactive category; its 30.00 shows only in a 2026 run)
//   Y 01-01     G26   Groceries Dr 120.00 / Petty cash Cr 120.00, corrected through correctManualEntry into
//               its reversal (the same day) and G26' Groceries Dr 100.00 / Petty cash Cr 100.00   (a pair reversed within a year, and a 'corrected' row)
//   2026-04-01  W26   Petty cash Dr 500.00 / Wages Cr 500.00, the G12 description and memo
//   2026-04-01  C     opening Canary 10.00 (the account G12 renames)
//   2026-05-01 .. 2026-05-30  J1..J30  Coin jar Dr 1.00 / Safe Cr 1.00               (30 rows on Coin jar and on Safe: paging; Safe overdrawn)
// Petty cash -830.00 (overdrawn): rows G26' -830, W26 -730, H -1230, U25 -1200, W25 1300, O 1000 (an asset: both reversed pairs hidden).
// Groceries (an expense, restarts on 1 January): rows G26' 20.00 corrected, R25 -80.00 reversal (same day: the later journal number first),
// the year line, G25 80.00 reversed.
// Sailboat own 45000.00, total 39000.00; Accumulated depreciation "Less:" ($6,000.00) on the chart, 6,000.00 Cr in its own register.
// Coin jar 30.00 (30 rows), Safe -30.00. Spare is an empty account (no line).
// Retained earnings and Net income depend on the run's year and are asserted by no test here: from 2027 every fixed-date line is a prior
// year's (retained earnings 300 + 500 - 2500 - 6000 - 30 - 80 = -7810.00) and the year to date is Groceries' 20.00 (net income -20.00).
import { journalNumbers, plantName, rawEntry, reverseDated } from '../../../../tests/db/helpers/gl-e2e.ts';

type Must = (sql: string, db?: string, as?: { role: string }) => { rows: string[][] };
type Tenant = <T>(uid: string, fn: (tx: any) => Promise<T>) => Promise<T>;
type Ledger = typeof import('@poly/ledger');
type Acct = { id: string; name: string };
export type SeededGl = {
  entity: string; empty: string; db: string;
  petty: Acct; wages: Acct; groceries: Acct; upkeep: Acct; hobby: Acct; sailboat: Acct; accDep: Acct; spare: Acct; canary: Acct; jar: Acct; safe: Acct;
  /** The custodial account's ledger account (custodial: the custodial_account id). */
  checking: Acct & { custodial: string };
  /** Entry ids and their journal numbers as stored (digits, no padding). */
  entries: Record<'O' | 'W25' | 'G25' | 'R25' | 'U25' | 'K' | 'S' | 'D' | 'H' | 'G26' | 'G26r' | 'G26c' | 'W26' | 'C', { id: string; number: string }>;
  /** Entry ids of J1..J30, oldest first. */
  jars: string[];
  /** G12's planted texts, as stored. */
  canaryName: string; bidiDescription: string; bidiMemo: string;
};

export const CANARY_NAME = '<img src=x onerror=alert(1)>';

export async function seedGl(o: { db: string; must: Must; asUserSql: (uid: string, db: string) => string; users: Record<'owner' | 'viewer', string>; tenant: Tenant; L: Ledger }): Promise<SeededGl> {
  const { db, must, users: u, tenant, L } = o;
  const one = (sql: string) => must(sql, db).rows[0]![0]!;
  const entityNamed = (name: string) => {
    must(`BEGIN; ${o.asUserSql(u.owner, db)}\nINSERT INTO public.entity (type_id, name, tax_classification, chart_template) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'trust'), '${name}', 'trust_grantor', 'bare');\nCOMMIT;`, db, { role: 'poly_app' });
    const id = one(`SELECT id FROM public.entity WHERE name = '${name}'`);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${id}', '${u.viewer}', 'viewer')`, db);
    return id;
  };
  const entity = entityNamed('Register Trust');
  const empty = entityNamed('Register Empty Trust');
  const group = (key: string) => one(`SELECT id FROM public.ledger_account WHERE entity_id = '${entity}' AND system_key = '${key}'`);
  const make = async (parentId: string, name: string, x: { taxTag?: string; contra?: boolean } = {}): Promise<Acct> =>
    ({ id: (await tenant(u.owner, (tx) => L.createAccount(tx, entity, { parentId, name, ...(x.taxTag ? { taxTag: x.taxTag } : {}), ...(x.contra ? { contra: true } : {}) } as never))).id, name });
  const petty = await make(group('assets'), 'Petty cash');
  const sailboat = await make(group('assets'), 'Sailboat');
  const accDep = await make(sailboat.id, 'Accumulated depreciation', { contra: true });
  const spare = await make(group('assets'), 'Spare');
  const canary = await make(group('assets'), 'Canary');
  const wages = await make(group('income'), 'Wages', { taxTag: 'ordinary_income' });
  const groceries = await make(group('living_expense'), 'Groceries', { taxTag: 'not_deductible' });
  const upkeep = await make(group('living_expense'), 'Boat upkeep', { taxTag: 'not_deductible' });
  const hobby = await make(group('living_expense'), 'Old hobby', { taxTag: 'not_deductible' });
  const jar = await make(group('assets'), 'Coin jar');
  const safe = await make(group('assets'), 'Safe');
  const cust = await tenant(u.owner, (tx) => L.createCustodialAccount(tx, { entityId: entity, name: 'Register Checking', institution: 'Bank Y', accountType: 'checking' }));
  const checking = { id: one(`SELECT id FROM public.ledger_account WHERE custodial_account_id = '${cust.id}'`), name: 'Register Checking', custodial: cust.id as string };

  const leg = (a: Acct, side: 'debit' | 'credit', amount: string, memo: string | null = null) => ({ accountId: a.id, side, amount, memo });
  const post = async (postingDate: string, description: string, lines: ReturnType<typeof leg>[]) =>
    (await tenant(u.owner, (tx) => L.postManualEntry(tx, entity, { postingDate, description, lines }))).entryId as string;
  const opening = async (a: Acct, postingDate: string, amount: string) =>
    (await tenant(u.owner, (tx) => L.postOpeningBalance(tx, entity, { accountId: a.id, postingDate, amount }))).entryId as string;

  // POLY-321: the run's year, not a typed one. From 1 January 2027 the typed 2026 dates left Groceries and Expenses at 0.00 for the year.
  const Y = new Date().getUTCFullYear();
  const O = await opening(petty, '2025-06-01', '1000.00');
  const W25 = await post('2025-11-15', 'November wages', [leg(petty, 'debit', '300.00'), leg(wages, 'credit', '300.00')]);
  const G25 = await post(`${Y - 1}-12-15`, 'December groceries', [leg(groceries, 'debit', '80.00'), leg(petty, 'credit', '80.00')]);
  // The reversal across 1 January: the app reverses on the original's date only, so this is the one hand-dated reversal (poly_app, as the owner).
  const R25 = reverseDated({ db, must, asUser: o.asUserSql(u.owner, db), entity, original: G25, date: `${Y}-01-01`, description: 'Reversal of December groceries' });
  const U25 = await post('2025-12-20', 'Hull repair', [leg(upkeep, 'debit', '2500.00'), leg(petty, 'credit', '2500.00')]);
  const K = await opening(checking, '2026-01-02', '2500.00');
  const S = await opening(sailboat, '2026-01-05', '45000.00');
  const D = await post('2026-02-01', 'Boat depreciation', [leg(upkeep, 'debit', '6000.00'), leg(accDep, 'credit', '6000.00')]);
  const H = await post('2026-02-15', 'Model kit', [leg(hobby, 'debit', '30.00'), leg(petty, 'credit', '30.00')]);
  await tenant(u.owner, (tx) => L.setAccountInactive(tx, entity, hobby.id, true));
  const G26 = await post(`${Y}-01-01`, 'March groceries', [leg(groceries, 'debit', '120.00'), leg(petty, 'credit', '120.00')]);
  const fixed = await tenant(u.owner, (tx) => L.correctManualEntry(tx, entity, G26, { kind: 'entry', postingDate: `${Y}-01-01`, description: 'March groceries', lines: [leg(groceries, 'debit', '100.00'), leg(petty, 'credit', '100.00')] }));
  const G26r = fixed.reversal.entryId;
  const G26c = fixed.replacement.entryId;
  // G12: W26 carries the bidi description and memo, which the app refuses at write; journal rows are append-only, so it is planted at insert.
  const W26 = rawEntry({ db, must, asUser: o.asUserSql(u.owner, db), entity, date: '2026-04-01', descriptionUescape: 'Payee <b>bold</b> \\05E9\\05DC\\05D5\\05DD text', lines: [[petty.id, '500.00', 'memo <i>x</i> \\0645\\0631\\062D\\0628\\0627 end'], [wages.id, '-500.00', null]] });
  const C = await opening(canary, '2026-04-01', '10.00');
  const jars: string[] = [];
  for (let d = 1; d <= 30; d++) jars.push(await post(`2026-05-${String(d).padStart(2, '0')}`, 'Coins in', [leg(jar, 'debit', '1.00'), leg(safe, 'credit', '1.00')]));

  // G12: text the app would refuse at write, planted as stored text (superuser, triggers off for these three rows only).
  // The database refuses bidi controls in a description or memo at every writer (0039's *_text_check), so the stored hostile text is mixed
  // direction (Hebrew, Arabic) with markup: drawn as text it reads literally; parsed, the <b> and <i> would vanish.
  const bidiDescription = 'Payee <b>bold</b> \u05E9\u05DC\u05D5\u05DD text';
  const bidiMemo = 'memo <i>x</i> \u0645\u0631\u062D\u0628\u0627 end';
  plantName({ db, must, account: canary.id, name: CANARY_NAME });

  const ids = { O, W25, G25, R25, U25, K, S, D, H, G26, G26r, G26c, W26, C };
  const nums = journalNumbers({ db, must, ids: Object.values(ids) });
  const entries = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, { id, number: nums[id]! }])) as SeededGl['entries'];
  return { entity, empty, db, petty, wages, groceries, upkeep, hobby, sailboat, accDep, spare, jar, safe, checking, jars, canary: { id: canary.id, name: CANARY_NAME }, entries, canaryName: CANARY_NAME, bidiDescription, bidiMemo };
}
