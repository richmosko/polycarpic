// One Recent activity row for the screen (DESIGN §5.2 #dashboard-book). Pure. Amounts are the read's 2-place strings.
import { formatMoney } from '../format/money';
import { activityHref, categoryText, type Tone } from './view';

export interface RecentIn {
  kind: 'imported' | 'manual';
  id: string;
  label: string;
  categories: readonly string[];
  amount: string | null;
  total?: string | null;
}
export interface ActivityRow { key: string; name: string; category: string; amount: string; tone: Tone; href: string }

/** Signed and coloured on the account's side; a hand transfer between two custodial accounts (no signed side) is the amount moved, unsigned. */
export function activityView(row: RecentIn, entity: string): ActivityRow {
  const base = { key: `${row.kind}:${row.id}`, name: row.label, category: categoryText(row.categories), href: activityHref(row, entity) };
  if (row.amount === null) return { ...base, amount: formatMoney(row.total ?? '0.00'), tone: 'neutral' };
  const text = formatMoney(row.amount);
  if (text.startsWith('−')) return { ...base, amount: text, tone: 'negative' };
  if (text === '$0.00') return { ...base, amount: text, tone: 'neutral' };
  return { ...base, amount: `+${text}`, tone: 'positive' };
}
