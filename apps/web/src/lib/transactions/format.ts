// Dates and times as drawn. A bank date is a calendar date (never shifted by a time zone); an instant shows in the reader's zone.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sep 12" from "2026-09-12". */
export function shortDate(date: string): string {
  const [, m, d] = date.split('-');
  return `${MONTHS[Number(m) - 1]} ${Number(d)}`;
}

/** "Sep 12, 2026". */
export const longDate = (date: string) => `${shortDate(date)}, ${date.slice(0, 4)}`;

/** "9:52 AM". */
export const clockTime = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', ' ');

const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "Sep 12, 2026, 9:41 AM". */
export const dateTime = (iso: string) => `${longDate(localDate(new Date(iso)))}, ${clockTime(iso)}`;

/** "today at 9:41 AM", or "Sep 12, 2026 at 9:41 AM". */
export function when(iso: string, now: Date = new Date()): string {
  const day = localDate(new Date(iso));
  return `${day === localDate(now) ? 'today' : longDate(day)} at ${clockTime(iso)}`;
}

export const sourceLine = (s: { accountName: string; institution: string | null; provider: string }) =>
  `${s.accountName}${s.institution ? ` · ${s.institution}` : ''} via ${s.provider.charAt(0).toUpperCase()}${s.provider.slice(1)}`;
