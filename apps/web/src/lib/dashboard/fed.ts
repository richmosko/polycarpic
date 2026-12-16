// A row's last-fed line (DESIGN §5.2 "Last fed"). Pure: the clock is the caller's `now`.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Older than this, a feed reads as stale. */
const STALE_AFTER = 3 * DAY;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface FedIn { custodialId: string; fedAt: string | null; attention: boolean }
export interface FedView { at: string | null; stale: boolean; attention: boolean }

/** The row's fed view: null when no feed covers it. Stale past 3 days, or when its connection needs attention. */
export function fedView(f: FedIn | undefined, now: Date): FedView | null {
  if (!f) return null;
  const old = f.fedAt !== null && now.getTime() - Date.parse(f.fedAt) > STALE_AFTER;
  return { at: f.fedAt, stale: old || f.attention, attention: f.attention };
}

const ago = (n: number, unit: string): string => `Fed ${n} ${unit}${n === 1 ? '' : 's'} ago`;

/** "Fed just now" under a minute, then minutes, hours, days; "Not fed yet" before the first run. */
export function fedText(at: string | null, now: Date): string {
  if (at === null) return 'Not fed yet';
  const d = Math.max(0, now.getTime() - Date.parse(at));
  if (d < MINUTE) return 'Fed just now';
  if (d < HOUR) return ago(Math.floor(d / MINUTE), 'minute');
  if (d < DAY) return ago(Math.floor(d / HOUR), 'hour');
  return ago(Math.floor(d / DAY), 'day');
}

const two = (n: number): string => String(n).padStart(2, '0');

/** The exact moment, in UTC, and the reason when the connection needs attention. */
export function fedTitle(at: string | null, attention: boolean): string {
  const why = attention ? 'Its connection needs attention: Custodial Accounts › Connections.' : '';
  if (at === null) return why;
  const t = new Date(at);
  const when = `Last fed ${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}, ${t.getUTCFullYear()}, ${two(t.getUTCHours())}:${two(t.getUTCMinutes())} UTC`;
  return why ? `${when}. ${why}` : when;
}
