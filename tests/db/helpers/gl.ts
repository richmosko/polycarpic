// POLY-206 test seam (qa, POLY-206d). Sources: process/cairn/reviews/POLY-206/inventory.md (§3 reads, §4.5 checks), seceng-206-read.md
// (G1-G13, Q-S1, Q-S2) and the lead's two plan comments on POLY-206 (Q-A1 live-only with the asOf condition, Q-A2 one row per entry).
// Every expected figure in the files that use this is worked out by hand from the fixture below, never read from the build.
//
// SEAM NAMES live in `gl()` and the route builders only, so a rename is one edit here.
//
// The fixture `glBooks` (one fedWorld: a bare-template Trust, so no template account names collide; POLY-209):
//   accounts planted as superuser under the bare chart:  Sailboat (asset, 1450) with Accumulated depreciation under it (contra asset, Cr, 1450-010);
//   Petty cash (asset, 1460); Boat loan (liability, 2450); Partner capital (equity, 3450); Old hobby (category under living expense, made inactive
//   after its entry). The world's own: checking (custodial, locked, `cash`), Wages (income), Groceries (living expense).
// Entries (debit-positive base amounts; M = hand entry through the product route, I = import through @poly/ledger):
//   M1 2025-06-01  Sailboat +45000.00, Petty cash +1000.00, Partner capital -46000.00
//   I1 2025-12-31  checking +2400.00, Wages -2400.00                                  (income on 31 Dec: RE on 1 Jan, NI on 31 Dec)
//   I2 2026-01-05  checking +500.00, checking +250.00, Wages -750.00                  (two bank lines on one account: one register row)
//   M2 2026-01-10  Groceries +281.49, Petty cash -281.49
//   M3 2026-01-20  Groceries +6000.00, Accumulated depreciation -6000.00            (the contra)
//   M4 2026-02-05  Petty cash +1000.00, Boat loan -1000.00
//   M5 2026-02-10  Petty cash +50.00, Wages -50.00      corrected through the route: reversal R5 dated 2026-02-10 (as the original),
//   M5' 2026-02-12 Petty cash +70.00, Wages -70.00      replacement
//   M6 2026-02-15  Old hobby +30.00, Petty cash -30.00  then Old hobby made inactive (a category may go inactive with a balance)
//   M7 today+1     Petty cash +5.00, Wages -5.00        (dated after the default asOf: counts nowhere today)
// Worked figures at asOf 2026-03-31 (every entry but M7):
//   Sailboat own 45000.00, total 39000.00 (45000 - 6000); Accumulated depreciation 6000.00 on its own (credit) side; Petty cash 1758.51
//   (1000 - 281.49 + 1000 + 50 - 50 + 70 - 30); checking 3150.00. Assets 43908.51. Liabilities 1000.00. Posted equity 46000.00.
//   Income ever 3220.00, expenses ever 6311.49 (281.49 + 6000 + 30). RE (before 2026-01-01) 2400.00; NI (2026-01-01..03-31) 820.00 - 6311.49 = -5491.49.
//   Identity: 43908.51 = 1000.00 + 46000.00 + 2400.00 + (-5491.49).
import { expect } from 'vitest';
import { acct, plantCategory } from './chart';
import { fedWorld } from './feeds';
import { correctRoute, posted, line, utcToday } from './manual';
import { asUser, handPost, one, raw, rowsOf, type User, type World } from './posting';
import { must } from './sql';
import { api, type Answer } from './web-api';

// ------------------------------------------------------------------ the seam (backend-lead-206); names settled with them, one place
// Seam @ 2f9a21cd5 (process/cairn/reviews/POLY-206/test-seam.md): query values are strings as received; asOf is positional and defaults to UTC today.
export type Ledger = {
  chartTree: (tx: any, e: string, asOf?: string) => Promise<any>;
  accountRegister: (tx: any, e: string, accountId: string, q: { page?: string | null; size?: string | null }, asOf?: string) => Promise<any>;
  journalEntries: (tx: any, e: string, q: { from?: string | null; to?: string | null; sort?: string | null; page?: string | null; size?: string | null; focus?: string | null }) => Promise<any>;
  ledgerEntry: (tx: any, e: string, entryId: string) => Promise<any>;
  netWorth: (tx: any, e: string, asOf: string) => Promise<any>;
  custodialSummary: (tx: any, e: string, asOf: string) => Promise<any[]>;
  LedgerRefused: new (...a: any[]) => Error;
  LedgerInputError: new (...a: any[]) => Error;
  /** The Principal's Q-P2 answer, one constant in the read. */
  CATEGORY_PERIOD: 'month' | 'year';
};
export const gl = async (): Promise<Ledger> => (await import('../../../packages/ledger/src/index.ts')) as any;

export const chartPath = (e: string) => `/api/v1/entities/${e}/chart`;
export const registerPath = (e: string, accountId: string) => `/api/v1/entities/${e}/accounts/${accountId}/register`;
export const journalPath = (e: string) => `/api/v1/entities/${e}/journal-entries`;
export const entryPath = (e: string, entryId: string) => `/api/v1/entities/${e}/journal-entries/${entryId}`;
export const get = (u: User | null, path: string): Promise<Answer> => api('GET', path, { handle: u?.handle });

// ------------------------------------------------------------------ money: two decimals (seam), compared in cents
const MONEY = /^-?\d+\.\d{2}$/; // the seam's money2: two decimals, signed
export function cents(s: unknown): bigint {
  expect(typeof s === 'string' && MONEY.test(s), `money string, got ${JSON.stringify(s)}`).toBe(true);
  const [w, f = ''] = (s as string).replace('-', '').split('.');
  const v = BigInt(w!) * 100n + BigInt(f.slice(0, 2).padEnd(2, '0'));
  expect(f.slice(2).replace(/0/g, ''), `${s}: below a cent`).toBe('');
  return (s as string).startsWith('-') ? -v : v;
}
export const c = (s: string): bigint => cents(s); // a literal of the worked figures

// ------------------------------------------------------------------ fixture
export type Books = {
  w: World;
  sailboat: string; accDep: string; petty: string; loan: string; capital: string; hobby: string;
  entries: Record<'M1' | 'I1' | 'I2' | 'M2' | 'M3' | 'M4' | 'M5' | 'R5' | 'M5r' | 'M6' | 'M7', string>;
  numbers: Record<string, string>;
  today: string;
};

const plant = (db: string, e: string, parentKey: string | { id: string }, number: string, name: string, cls: string, side: string, contra = false): string => {
  const parent = typeof parentKey === 'string' ? `(SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = '${parentKey}')` : `'${parentKey.id}'`;
  return one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, contra)
    VALUES ('${e}', '${number}', '${name}', '${cls}', '${side}', 'USD', ${parent}, ${contra}) RETURNING id`);
};

/** The fixture above. `o.tag` keeps names unique where a test file builds two. */
export async function glBooks(db: string): Promise<Books> {
  const w = await fedWorld(db);
  const sailboat = plant(db, w.e, 'assets', '1450', 'Sailboat', 'asset', 'debit');
  const accDep = plant(db, w.e, { id: sailboat }, '1450-010', 'Accumulated depreciation', 'asset', 'credit', true);
  const petty = plant(db, w.e, 'assets', '1460', 'Petty cash', 'asset', 'debit');
  const loan = plant(db, w.e, 'liabilities', '2450', 'Boat loan', 'liability', 'credit');
  const capital = plant(db, w.e, 'equity', '3450', 'Partner capital', 'equity', 'credit');
  const hobby = plantCategory(db, w.e, 'living_expense', 'Old hobby', 'not_deductible');
  const today = utcToday(db);
  const M1 = (await posted(w, [line(sailboat, 'debit', '45000.00'), line(petty, 'debit', '1000.00'), line(capital, 'credit', '46000.00')], { date: '2025-06-01', description: 'Boat bought' })).entryId;
  const r1 = raw(w, { amount: '2400.00', date: '2025-12-31', payee: 'Payroll December' });
  const I1 = (await handPost(w, w.manager, [r1], [{ account: w.cash, amount: '2400.00' }, { account: w.income, amount: '-2400.00' }])).entry;
  const r2 = raw(w, { amount: '500.00', date: '2026-01-05', payee: 'Payroll part one' });
  const r3 = raw(w, { amount: '250.00', date: '2026-01-05', payee: 'Payroll part two' });
  const I2 = (await handPost(w, w.manager, [r2, r3], [{ account: w.cash, amount: '500.00' }, { account: w.cash, amount: '250.00' }, { account: w.income, amount: '-750.00' }])).entry;
  const M2 = (await posted(w, [line(w.expenses, 'debit', '281.49'), line(petty, 'credit', '281.49')], { date: '2026-01-10', description: 'Groceries' })).entryId;
  const M3 = (await posted(w, [line(w.expenses, 'debit', '6000.00'), line(accDep, 'credit', '6000.00')], { date: '2026-01-20', description: 'Depreciation' })).entryId;
  const M4 = (await posted(w, [line(petty, 'debit', '1000.00'), line(loan, 'credit', '1000.00')], { date: '2026-02-05', description: 'Loan drawn' })).entryId;
  const M5 = (await posted(w, [line(petty, 'debit', '50.00'), line(w.income, 'credit', '50.00')], { date: '2026-02-10', description: 'Tip' })).entryId;
  const fix = await correctRoute(w, w.manager, M5, { kind: 'entry', postingDate: '2026-02-12', description: 'Tip corrected', lines: [line(petty, 'debit', '70.00'), line(w.income, 'credit', '70.00')] });
  expect(fix.status, fix.text).toBe(201);
  const R5: string = fix.body.reversal.entryId;
  const M5r: string = fix.body.replacement.entryId;
  const M6 = (await posted(w, [line(hobby, 'debit', '30.00'), line(petty, 'credit', '30.00')], { date: '2026-02-15', description: 'Hobby kit' })).entryId;
  must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${hobby}'`, db);
  const M7 = (await posted(w, [line(petty, 'debit', '5.00'), line(w.income, 'credit', '5.00')], { date: utcToday(db, 1), description: 'Tomorrow' })).entryId;
  const entries = { M1, I1, I2, M2, M3, M4, M5, R5, M5r, M6, M7 };
  const numbers = Object.fromEntries(Object.entries(entries).map(([k, id]) => [k, one(db, `SELECT journal_number::text FROM public.journal_entry WHERE id = '${id}'`)]));
  return { w, sailboat, accDep, petty, loan, capital, hobby, entries, numbers, today };
}

/**
 * The case the inventory misses (lead's plan, Q-A1): a reversal dated AFTER its original. The product dates a reversal as its original, so the
 * pair is planted as poly_app by raw SQL (an unmarked reversal mirroring the original line by line; L1 admits it, no rule ties the dates).
 * Returns the reversal's id.
 */
export async function reverseOn(w: World, as: User, original: string, date: string): Promise<string> {
  const lines = rowsOf(w.db, `SELECT line_no, account_id, base_amount::text FROM public.journal_line WHERE entry_id = '${original}' ORDER BY line_no`);
  return asUser(as, async (q) => {
    const id = (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref, reverses_entry_id) VALUES ($1, $2, 'qa reversal', NULL, $3) RETURNING id`, [w.e, date, original]))[0].id as string;
    for (const [n, a, amt] of lines) {
      const neg = amt!.startsWith('-') ? amt!.slice(1) : `-${amt}`;
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5::numeric, $5::numeric)`, [id, w.e, Number(n), a, neg]);
    }
    return id;
  });
}

/** A row of a ChartTree by account id; fails the test when absent. */
export function rowOf(tree: any, id: string): any {
  const r = (tree.accounts as any[]).find((x) => x.id === id);
  expect(r, `chart row ${id}`).toBeDefined();
  return r;
}
export const rootOf = (db: string, e: string, key: string): string => acct(db, e, key).id;
