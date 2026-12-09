// How an entry number and a hash read on the page (ARCH §3.2.9): `JE-` plus the zero-padded number, a shortened hash, the full hash behind Copy.
export const jeId = (n: number | string): string => `JE-${String(n).padStart(6, '0')}`;

/** Eight groups of eight, the form people compare. */
export const hashGroups = (hash: string): string[] => hash.match(/.{1,8}/g) ?? [];
export const hashShort = (hash: string): string => `${hash.slice(0, 8)}…${hash.slice(-8)}`;
export const hashSpaced = (hash: string): string => hashGroups(hash).join(' ');

/** What Copy puts on the clipboard: the Journal ID, the version and the 64 characters on one line. */
export const copyLine = (n: number | string, alg: number, hash: string): string => `${jeId(n)} v${alg} ${hash}`;

export const count = (n: number): string => n.toLocaleString('en-US');

/** `4.2 MB`, `38 KB`: decimal units, as the design's file rows read. */
export function bytesLabel(n: number): string {
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${Math.round(n / 1000)} KB`;
  const mb = n / 1_000_000;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');
/** `Dec 8, 2026, 14:03` in the viewer's own time zone, as the design's receipt reads. */
export function whenLabel(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
export function clock(iso: string, seconds = false): string {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}${seconds ? `:${two(d.getSeconds())}` : ''}`;
}

/** The receipt's "entries since" line: the current entry number minus the receipt's (numbering is gapless, R8). Null when none. */
export function sinceLine(receiptHead: number | null, current: number | null, tail = 'in it'): string | null {
  const now = current ?? 0;
  const from = receiptHead ?? 0;
  const n = now - from;
  if (n <= 0) return null;
  const range = n === 1 ? jeId(from + 1) : `${jeId(from + 1)} to ${jeId(now)}`;
  return `${count(n)} ${n === 1 ? 'entry' : 'entries'} posted since (${range}) ${n === 1 ? 'isn’t' : 'aren’t'} ${tail}.`;
}
