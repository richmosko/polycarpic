// The Journal entries card's pure rules (DESIGN § General Ledger: Journal entries card, Journal ID links): the `#je-` hash, the date presets,
// the range button's words, the sorts' names and each row's second line.
import { JOURNAL_SORTS, type JournalRow, type JournalSort } from '@poly/ledger/chart';
import { journalId } from '../transactions/requests';
import { rangeText } from './figures';

/** G8: the fragment is `je-` and 1 to 19 digits, nothing else. Returns the journal number without leading zeros, or null. Never put in a selector. */
export function parseJeHash(hash: string): string | null {
  const m = /^#?je-(\d{1,19})$/.exec(hash);
  return m ? m[1]!.replace(/^0+(?=\d)/, '') : null;
}
/** The row's anchor id, as the Journal ID shows: `je-000212`. */
export const anchorOf = (journalNumber: string): string => `je-${journalId(journalNumber).slice(3)}`;
/** Same journal number, however padded. */
export const sameNumber = (a: string, b: string): boolean => a.replace(/^0+(?=\d)/, '') === b.replace(/^0+(?=\d)/, '');

/** A link to one entry on the Journal entries card: the entry's id rides in `focus` (the read finds its page) and its number in the hash. */
export const entryLink = (entityId: string, entryId: string, journalNumber: string): string =>
  `/general-ledger?${new URLSearchParams({ entity: entityId, focus: entryId })}#${anchorOf(journalNumber)}`;

export const PRESETS = ['month', 'last30', 'quarter', 'ytd', 'lastYear', 'all'] as const;
export type Preset = (typeof PRESETS)[number];
export const PRESET_LABEL: Record<Preset, string> = {
  month: 'This month',
  last30: 'Last 30 days',
  quarter: 'This quarter',
  ytd: 'Year to date',
  lastYear: 'Last year',
  all: 'All dates',
};
/** The widest days the read takes (it refuses a day before 1000-01-01). */
export const ALL_FROM = '1000-01-01';
export const ALL_TO = '9999-12-31';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);

/** A preset's days, ending today (UTC) except Last year and All dates. */
export function presetRange(p: Preset, today: string): { from: string; to: string } {
  const t = day(today);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  switch (p) {
    case 'month':
      return { from: iso(new Date(Date.UTC(y, m, 1))), to: today };
    case 'last30':
      return { from: iso(new Date(t.getTime() - 29 * 86400000)), to: today };
    case 'quarter':
      return { from: iso(new Date(Date.UTC(y, m - (m % 3), 1))), to: today };
    case 'ytd':
      return { from: `${y}-01-01`, to: today };
    case 'lastYear':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case 'all':
      return { from: ALL_FROM, to: ALL_TO };
  }
}

/** The month holding a day, to its last day: the range an entry dated outside the default one is shown in. */
export function monthOf(date: string): { from: string; to: string } {
  const d = day(date);
  return { from: iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))), to: iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))) };
}

/** The range button's words: "This month · Sep 1–12", "All dates", or the days themselves. */
export function rangeLabel(preset: Preset | null, r: { from: string; to: string }): string {
  if (preset === 'all') return PRESET_LABEL.all;
  const days = rangeText(r);
  return preset ? `${PRESET_LABEL[preset]} · ${days}` : days;
}

export const SORT_LABEL: Record<JournalSort, string> = {
  date_desc: 'Date, newest first',
  date_asc: 'Date, oldest first',
  amount_desc: 'Amount, largest first',
  amount_asc: 'Amount, smallest first',
  jid_desc: 'Journal ID, highest first',
  jid_asc: 'Journal ID, lowest first',
};
export const isSort = (s: string): s is JournalSort => (JOURNAL_SORTS as readonly string[]).includes(s);

/** A row's second line: what it is linked to, by Journal ID. */
export function linkLine(r: Pick<JournalRow, 'reverses' | 'reversedBy' | 'corrects'> & { description?: string }): string | null {
  // A reversal the app wrote is described "Reversal of JE-…" already; the line would say it twice.
  if (r.reverses) return r.description?.includes(journalId(r.reverses)) ? null : `reversal of ${journalId(r.reverses)}`;
  if (r.reversedBy) return `reversed by ${journalId(r.reversedBy)}`;
  if (r.corrects.length) return `corrects ${r.corrects.map(journalId).join(', ')}`;
  return null;
}

/** "From must be on or before To", or null when the two days make a range the read takes. */
export function rangeFault(from: string, to: string): string | null {
  const ok = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(day(s).getTime()) && iso(day(s)) === s && s >= ALL_FROM;
  if (!ok(from) || !ok(to)) return 'Choose a day for each end.';
  return from > to ? 'The first day must be on or before the last.' : null;
}
