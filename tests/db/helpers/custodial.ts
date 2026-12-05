// POLY-108 test seam: the ruled chart (arch-ruling.md 1.3) and small helpers shared by the custodial files.
import { must } from './pg';

/** The 15 seeded rows, row for row: [number, name, class, normal_side, parent number, nature_class, tax_tag]. */
export const CHART: ReadonlyArray<[string, string, string, string, string | null, string | null, string | null]> = [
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
export function chartOf(db: string, entity: string): (string | null)[][] {
  return must(`SELECT a.number, a.name, a.class, a.normal_side, p.number, a.nature_class, a.tax_tag, a.currency
    FROM public.ledger_account a LEFT JOIN public.ledger_account p ON p.id = a.parent_id AND p.entity_id = a.entity_id
    WHERE a.entity_id = '${entity}' AND a.number = ANY (ARRAY['${CHART.map((r) => r[0]).join("','")}'])
    ORDER BY a.number COLLATE "C"`, db).rows.map((r) => r.map((c) => (c === '' ? null : c))); // psql -At prints null as an empty string; no seeded name or number is empty
}
/** CHART in the shape and order chartOf returns (currency appended, ordered by number as text, C collation). */
export const chartWant = (): (string | null)[][] =>
  CHART.map((r) => [...r, 'USD']).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
