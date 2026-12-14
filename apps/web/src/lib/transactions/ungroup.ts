// Ungrouping an imported entry (POLY-222 ruling §4–§5, DESIGN § Ungrouping an entry): the bank lines and the rows they belong to, what the dialog opens
// with, the body it sends, and the refusals in the drawn words. The page names only which bank transactions go together; it never sends a bank field.
import type { JournalAnswer } from '../journal/requests';
import { clockTime, shortDate } from './format';
import { cents, money, signed } from './money';
import type { PostableAccount, PostedRow, Side } from './types';

/** One locked bank line of the entry, in line order, with the bank transaction it is paired with. */
export type UgLine = {
  /** 1-based, as the dialog numbers it. */
  n: number;
  path: string;
  side: Side;
  /** Cents, debit positive: the sign Posted shows the row with. */
  signed: bigint;
  memo: string | null;
  rawTransactionId: string | null;
};

export type UgEntry = {
  /** The entry's number in the dialog ("Entry 3"). */
  k: number;
  lines: UgLine[];
  /** Cents, debit positive: the bank lines' sum. */
  sum: bigint;
};

const lineSigned = (side: Side, amount: string) => (side === 'debit' ? cents(amount) : -cents(amount));

/**
 * The entry's bank lines paired one to one with its rows on the page. A row names its line when the read paired it (`bankLine`); otherwise the page pairs
 * by amount and memo, in line order against rows in id order, and only when that is a bijection. Any line left without a row keeps a null id: the server
 * decides (D8, a group cut by the page limit).
 */
export function ugLines(row: PostedRow, rows: readonly PostedRow[]): UgLine[] {
  const own = rows.filter((r) => r.entryId === row.entryId);
  const lines = row.bankLines.map((l, i) => ({ n: i + 1, path: l.path, side: l.side, signed: lineSigned(l.side, l.amount), memo: l.memo, rawTransactionId: null as string | null }));
  const indexed = own.filter((r) => typeof (r as { bankLine?: unknown }).bankLine === 'number');
  if (indexed.length === own.length && own.length > 0) {
    for (const r of indexed) {
      const at = lines[(r as unknown as { bankLine: number }).bankLine];
      if (at) at.rawTransactionId = r.rawTransactionId;
    }
    return lines;
  }
  const free = [...own].sort((a, b) => a.rawTransactionId.localeCompare(b.rawTransactionId));
  for (const l of lines) {
    const at = free.findIndex((r) => cents(r.amount) === l.signed && r.payee === l.memo);
    if (at < 0) continue;
    l.rawTransactionId = free[at]!.rawTransactionId;
    free.splice(at, 1);
  }
  return lines;
}

/** The entries that hold a line, in entry order; `to[i]` is line i's entry number. */
export function ugEntries(lines: readonly UgLine[], to: readonly number[]): UgEntry[] {
  const by = new Map<number, UgLine[]>();
  lines.forEach((l, i) => by.set(to[i]!, [...(by.get(to[i]!) ?? []), l]));
  return [...by.keys()].sort((a, b) => a - b).map((k) => {
    const ls = by.get(k)!;
    return { k, lines: ls, sum: ls.reduce((s, l) => s + l.signed, 0n) };
  });
}

/** "1", "1 and 3", "1, 2 and 3". */
export const joinList = (xs: readonly (string | number)[]): string => (xs.length < 2 ? String(xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** "Lines 1 and 3 · 2 bank transactions · $10.75". */
export const entryMeta = (e: UgEntry): string =>
  `${e.lines.length === 1 ? 'Line' : 'Lines'} ${joinList(e.lines.map((l) => l.n))} · ${e.lines.length} bank transaction${e.lines.length === 1 ? '' : 's'} · ${money(e.sum)}`;

/** Under the bank lines: "Lines 1 to 3 are …" (two: "Lines 1 and 2 are …"). */
export const bankNote = (n: number): string => `Lines 1 ${n === 2 ? 'and' : 'to'} ${n} are from the bank, so their account, amount and date can’t change. Choose the new entry each one goes to.`;

/** What a new entry opens with: the original's category when it had one line of the manager's, else Suspense with the reason. */
export function startCategory(row: PostedRow, accounts: readonly PostableAccount[]): { accountId: string; note: string | null } {
  const jid = `JE-${row.journalNumber.padStart(6, '0')}`;
  const only = row.lines.length === 1 ? row.lines[0]!.accountId : null;
  if (only) return { accountId: only, note: null };
  const suspense = accounts.find((a) => a.number === '1900')?.id ?? '';
  const why = row.lines.length === 0 ? `${jid} had no line of yours` : `${jid} used ${row.lines.length === 2 ? 'two' : row.lines.length} categories`;
  return { accountId: suspense, note: `${why}, so this entry starts in Suspense. Choose its category now, or post and correct it later.` };
}

/** The posting rule's description for one group (Q4-A): the payee every transaction shares, else "2 transactions, Sep 12". */
export function startDescription(payees: readonly string[], postedDate: string): string {
  const set = new Set(payees);
  return set.size === 1 ? [...set][0]! : `${payees.length} transactions, ${shortDate(postedDate)}`;
}

/** The row payee of each line in an entry, for its description: a line with no row on the page counts its memo. */
export const payeesOf = (e: UgEntry, rows: readonly PostedRow[]): string[] => e.lines.map((l) => rows.find((r) => r.rawTransactionId === l.rawTransactionId)?.payee ?? l.memo ?? '');

/** "DR 7265 Coffee shops $10.75" and the bank side(s) "CR Bank Y checking $6.50 + $4.25": the category takes the side opposite the bank's sum. */
export function entryLegs(e: UgEntry, category: string): { side: Side; text: string }[] {
  const cat: { side: Side; text: string } = { side: e.sum < 0n ? 'debit' : 'credit', text: `${category} ${money(e.sum)}`.trim() };
  const bank = new Map<string, UgLine[]>();
  for (const l of e.lines) {
    const key = `${l.signed < 0n ? 'credit' : 'debit'}|${l.path.split(' › ').at(-1) ?? l.path}`;
    bank.set(key, [...(bank.get(key) ?? []), l]);
  }
  return [cat, ...[...bank].map(([key, ls]) => ({ side: key.split('|')[0] as Side, text: `${key.split('|')[1]} ${ls.map((l) => money(l.signed)).join(' + ')}` }))];
}

/** A zero-sum entry's error (D in the zero-sum redraw): "Lines 1 and 2 add up to $0.00 (−$6.50 and +$6.50), so …". */
export const zeroText = (e: UgEntry): string =>
  `Lines ${joinList(e.lines.map((l) => l.n))} add up to $0.00 (${joinList(e.lines.map((l) => signed(l.signed)))}), so this entry would post nothing. Move one of them to another entry.`;

/** Posting adds, second item: "2 new entries, dated the same: entry 1 with lines 1 and 3 and entry 2 with line 2. Each balances on its own." */
export function addsText(entries: readonly UgEntry[]): string {
  if (entries.length < 2) return 'New entries: put the bank transactions in at least two entries to ungroup.';
  const parts = entries.map((e) => `entry ${e.k} with ${e.lines.length === 1 ? 'line' : 'lines'} ${joinList(e.lines.map((l) => l.n))}`);
  return `${entries.length} new entries, dated the same: ${joinList(parts)}. Each balances on its own.`;
}

/** The footer status: "3 entries · $16.50"; a transfer, whose lines add up to nothing: "2 entries · $250.00 each". */
export function footerText(entries: readonly UgEntry[], lines: readonly UgLine[]): string {
  const total = lines.reduce((s, l) => s + l.signed, 0n);
  const count = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
  if (total === 0n && lines.length > 0) return `${count} · ${money(lines[0]!.signed)} each`;
  return `${count} · ${money(total)}`;
}

export type UngroupGroup = { rawTransactionIds: string[]; description: string; accountId: string };
export type UngroupBody = { groups: UngroupGroup[] };

/** The body the route takes (§5): the entries that hold a line, in entry order. Nothing about a bank line but which transactions go together (P6). */
export const ungroupBody = (entries: readonly UgEntry[], field: (k: number) => { description: string; accountId: string }): UngroupBody => ({
  groups: entries.map((e) => ({ rawTransactionIds: e.lines.map((l) => l.rawTransactionId ?? ''), ...field(e.k) })),
});

export type UngroupRefusal = {
  lead: string;
  text: string;
  closeOnly: boolean;
  /** Closing reads the page again. */
  reloads: boolean;
  /** The entry (dialog number) whose category is marked, and the words under it. */
  entry?: number;
  entryHelp?: string;
  /** No answer: the list behind is read again. */
  unknown?: boolean;
  /** 429: Ungroup comes back after a minute. */
  cool?: boolean;
};

export type UngroupContext = {
  entity: string;
  /** "JE-000219". */
  journalId: string;
  /** The dialog's entry number of the k-th group sent (1-based). */
  entryOf: (group: number) => number;
  /** "7260 Restaurants" for an entry number. */
  category: (entry: number) => string;
};

const NOT_SAVED = 'Not saved.';
const GENERIC = 'This couldn’t be saved, so nothing changed. Close and open the entry again to see it as it is now.';

/** Ruling §5's table, each code to the drawn text (DESIGN § Ungrouping an entry, Refusals). */
export function ungroupRefusal(a: JournalAnswer, c: UngroupContext): UngroupRefusal {
  const live = (text: string, more: Partial<UngroupRefusal> = {}): UngroupRefusal => ({ lead: NOT_SAVED, text, closeOnly: false, reloads: false, ...more });
  const dead = (text: string): UngroupRefusal => ({ lead: NOT_SAVED, text, closeOnly: true, reloads: true });
  const { status, code } = a;
  const jid = c.journalId;

  if (status === 0) return { lead: 'No answer.', text: 'The server didn’t answer, so we can’t tell whether the entries were saved. Check the entry on Posted before you try again.', closeOnly: false, reloads: false, unknown: true };
  if (status === 429) return live('Too many requests in the last minute. Wait a minute, then try again.', { cool: true });
  if (status === 413) return live('This is too much to save at once, so nothing changed. Shorten some descriptions and try again.');
  if (status === 403) return dead(`You can no longer ungroup entries in ${c.entity}. Nothing changed.`);
  if (status === 404) return dead(`${c.entity} isn’t available to you now, so nothing was saved. Close to reload the page.`);
  if (status === 409 && code === 'already_corrected') {
    if (!a.at) return dead(`${jid} has already been ungrouped or corrected, so it can’t be ungrouped now. Close to see the entry as it is now.`);
    const by = a.by?.kind === 'member' ? a.by.name : 'Another manager';
    return dead(`${by} ungrouped or corrected ${jid} at ${clockTime(a.at)}, so it can’t be ungrouped now. Close to see the entry as it is now.`);
  }
  if (status === 409 && code === 'ungroup_unmatched')
    return dead(`A bank line of ${jid} doesn’t match its bank transaction exactly, so this entry can’t be ungrouped and nothing changed. Correct entry still works on it.`);
  if (status === 409 && code === 'import_check')
    return live('A check on imported entries refused this ungroup as it was saved, so nothing changed. Your choices are still here: post again, or close and open the entry again to see it as it is now.');
  if (status === 422 && (code === 'inactive_account' || code === 'not_postable') && a.group) {
    const entry = c.entryOf(a.group);
    const named = c.category(entry);
    const inactive = code === 'inactive_account';
    return live(
      inactive
        ? `Entry ${entry}’s category, ${named}, was made inactive after you opened this, so nothing changed. Choose another category and post again.`
        : `Entry ${entry}’s category, ${named}, can no longer take entries (it was changed after you opened this), so nothing changed. Choose another category and post again.`,
      { entry, entryHelp: inactive ? `Inactive: ${named} takes no new entries. Choose another category.` : 'This category no longer takes entries. Choose another category.' },
    );
  }
  return dead(GENERIC);
}

// ---- Posted: who can ungroup, and what an ungroup left behind -----------------------------------------------------------------------------

export type Ungroupable = 'yes' | 'one_line' | 'unmatched';
/** D8: worked out by the Posted read with the route's own pairing. */
export const ungroupableOf = (row: PostedRow): Ungroupable => (row as PostedRow & { ungroupable?: Ungroupable }).ungroupable ?? (row.bankLines.length > 1 ? 'yes' : 'one_line');

export type Successor = { entryId: string; journalNumber: string; rawTransactionId: string | null };
type Trail = PostedRow['trail'][number];
/** The entries that replaced an original (D10); empty on a reversal. */
export const replacedByOf = (t: Trail): Successor[] => (t as Trail & { replacedBy?: Successor[] }).replacedBy ?? [];
/** An original replaced by more than one entry was ungrouped; by one, corrected. */
export const wasUngrouped = (t: Trail | undefined): boolean => (t ? replacedByOf(t).length > 1 : false);

/** The note under the legs when Ungroup is offered but disabled (#popover-unmatched). */
export const UNMATCHED_NOTE = 'This entry can’t be ungrouped: a bank line doesn’t match its bank transaction exactly. Correct entry still works on it.';
/** A matched transfer's note under its legs (#popover-transfer). */
export const TRANSFER_NOTE = 'Both lines come from bank feeds, so this entry has no line of yours to correct. If these two weren’t one transfer, ungroup them into separate entries.';
