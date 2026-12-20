// POLY-108 test seam: the ruled chart (arch-ruling.md 1.3) and small helpers shared by the custodial files.
import { must } from './pg';

/**
 * The 17 base rows of a new entity, row for row (POLY-65 ruling §3, §5): [number, name, class, normal_side, parent number, nature_class, tax_tag].
 * Numbers are the ruling's map. The names of 5000/6000/7000 are ux-designer's and are not in the ruling: they follow the architect's draft
 * (temp/poly-65-person-template.md) and are the one place to confirm with ux.
 */
export const CHART: ReadonlyArray<[string, string, string, string, string | null, string | null, string | null]> = [
  ['1000', 'Assets', 'asset', 'debit', null, null, null],
  ['1100', 'Cash and cash equivalents', 'asset', 'debit', '1000', 'cash', null],
  ['1200', 'Fixed income securities', 'asset', 'debit', '1000', 'fixed_income', null],
  ['1300', 'Marketable securities', 'asset', 'debit', '1000', 'marketable', null],
  ['1400', 'Alternative investment assets', 'asset', 'debit', '1000', 'alternative', null],
  ['1500', 'Cash in Transit', 'asset', 'debit', '1000', null, null],
  ['1900', 'Suspense', 'asset', 'debit', '1000', null, null],
  ['2000', 'Liabilities', 'liability', 'credit', null, null, null],
  ['2100', 'Credit cards', 'liability', 'credit', '2000', null, null],
  ['3000', 'Equity', 'equity', 'credit', null, null, null],
  ['3100', 'Opening Balance Equity', 'equity', 'credit', '3000', null, null],
  ['3200', 'Reconciliation adjustments', 'equity', 'credit', '3000', null, null], // POLY-216 0054 D1: seeded for every entity
  ['4000', 'Income', 'income', 'credit', null, null, null],
  ['4100', 'Realized gains, short-term', 'income', 'credit', '4000', null, 'st_gain'],
  ['4200', 'Realized gains, long-term', 'income', 'credit', '4000', null, 'lt_gain'],
  // POLY-243 0067: the Expenses root at 5000; the three groups under it, the investment group at 5010, with the short names (K7).
  ['5000', 'Expenses', 'expense', 'debit', null, null, null],
  ['5010', 'Investment expenses', 'expense', 'debit', '5000', null, null],
  ['6000', 'Deductible expenses', 'expense', 'debit', '5000', null, null],
  ['7000', 'Non-deductible expenses', 'expense', 'debit', '5000', null, null],
];

/** What migration 0036's backfill seeds (the 15 rows before POLY-65's renumbering); only the 0036 tests read it. */
export const OLD_CHART: typeof CHART = [
  ['1', 'Assets', 'asset', 'debit', null, null, null],
  ['11', 'Cash and cash equivalents', 'asset', 'debit', '1', 'cash', null],
  ['12', 'Fixed income securities', 'asset', 'debit', '1', 'fixed_income', null],
  ['13', 'Marketable securities', 'asset', 'debit', '1', 'marketable', null],
  ['14', 'Alternative investment assets', 'asset', 'debit', '1', 'alternative', null],
  ['15', 'Cash in Transit', 'asset', 'debit', '1', null, null],
  ['19', 'Suspense', 'asset', 'debit', '1', null, null],
  ['2', 'Liabilities', 'liability', 'credit', null, null, null],
  ['21', 'Credit cards', 'liability', 'credit', '2', null, null],
  ['3', 'Equity', 'equity', 'credit', null, null, null],
  ['31', 'Opening Balance Equity', 'equity', 'credit', '3', null, null],
  ['4', 'Income', 'income', 'credit', null, null, null],
  ['41', 'Realized gains, short-term', 'income', 'credit', '4', null, 'st_gain'],
  ['42', 'Realized gains, long-term', 'income', 'credit', '4', null, 'lt_gain'],
  ['5', 'Expenses', 'expense', 'debit', null, null, null],
];

/** The entity's seeded chart as superuser: [number, name, class, normal_side, parent number, nature_class, tax_tag, currency], by number. */
export function chartOf(db: string, entity: string, chart: typeof CHART = CHART): (string | null)[][] {
  return must(`SELECT a.number, a.name, a.class, a.normal_side, p.number, a.nature_class, a.tax_tag, a.currency
    FROM public.ledger_account a LEFT JOIN public.ledger_account p ON p.id = a.parent_id AND p.entity_id = a.entity_id
    WHERE a.entity_id = '${entity}' AND a.number = ANY (ARRAY['${chart.map((r) => r[0]).join("','")}'])
    ORDER BY a.number COLLATE "C"`, db).rows.map((r) => r.map((c) => (c === '' ? null : c))); // psql -At prints null as an empty string; no seeded name or number is empty
}
/** CHART in the shape and order chartOf returns (currency appended, ordered by number as text, C collation). */
export const chartWant = (chart: typeof CHART = CHART): (string | null)[][] =>
  chart.map((r) => [...r, 'USD']).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
