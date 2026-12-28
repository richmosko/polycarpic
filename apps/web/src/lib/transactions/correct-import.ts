// Correcting an imported entry (POLY-219 ruling §4–§6): what the dialog opens with, what it sends, and the refusals in the drawn words.
import { textProblem } from '../journal/model';
import type { ImportBody, JournalAnswer, SentLine } from '../journal/requests';
import { lineCents, sideOf, type EditLine } from './edit';
import { clockTime } from './format';
import { cents, decimal } from './money';
import type { PostedRow, Side } from './types';

/** SC7: the in-place confirm ignores any activation this soon after it renders (the second click of a double click). */
export const CONFIRM_DELAY_MS = 600;

export type BankLine = PostedRow['bankLines'][number];

/** Ruling §6 row 1: the Category cell is a control only for one line of the manager's against one bank line, on an entry that can be corrected, for a manager. */
export const quickEligible = (row: PostedRow, canPost: boolean): boolean => canPost && row.correctable === 'yes' && row.lines.length === 1 && row.bankLines.length === 1;

const signedLine = (side: Side, amount: string) => (side === 'debit' ? cents(amount) : -cents(amount));

/** What the manager's lines must add up to, debit positive: the bank lines' signed sum, negated. */
export const bankTargetCents = (row: Pick<PostedRow, 'bankLines'>): bigint => -row.bankLines.reduce((s, l) => s + signedLine(l.side, l.amount), 0n);

/** The live entry's own lines (the manager's, never the bank's), as the dialog opens with them. */
export const startLines = (row: Pick<PostedRow, 'lines'>): SentLine[] => row.lines.map((l) => ({ accountId: l.accountId ?? '', side: l.side, amount: decimal(cents(l.amount)), memo: l.memo }));

/** The manager's lines as typed: signed sum, debit positive. A line with no readable amount counts nothing. */
export const linesCents = (lines: EditLine[]): bigint => lines.reduce((s, l) => s + (sideOf(l) === 'debit' ? 1n : -1n) * (lineCents(l) ?? 0n), 0n);

/** The body the route takes (§4). It never carries a bank field: the server copies the bank lines itself (M5). */
export const importBody = (description: string, lines: SentLine[]): ImportBody => ({ kind: 'import', description, lines: lines.map((l) => ({ accountId: l.accountId, side: l.side, amount: l.amount, memo: l.memo })) });

/** D1: the row's one line with only its account changed; the description goes back as it is. */
export function quickBody(row: PostedRow, accountId: string): ImportBody {
  const l = row.lines[0]!;
  return { kind: 'import', description: row.description, lines: [{ accountId, side: l.side, amount: decimal(cents(l.amount)), memo: l.memo }] };
}

/** Addendum 1 SC12: the hand text rule (`checkField(…, true)`) on the description, before the quick confirm offers Change category. */
export type DescriptionProblem = 'empty' | 'long' | 'hidden';
export const descriptionProblem = (text: string): DescriptionProblem | null => textProblem(text, true);

/** #quick-desc: why the confirm offers no Change category (DESIGN § Correcting an imported entry). */
export const QUICK_DESC: Record<DescriptionProblem, (d: string) => string> = {
  hidden: (d) => `This entry’s description, “${d}”, holds hidden formatting characters from the bank, which a correction can’t keep.`,
  empty: () => 'This entry has no description, and a correction needs one.',
  long: () => 'This entry’s description is longer than 500 characters, the most a correction keeps.',
};
export const QUICK_DESC_TAIL = 'Correct entry opens with your category chosen and the description marked, so you can fix it and post.';

/** D1: a refusal the confirm cannot answer in place opens Correct entry (fields live); the rest show in the confirm with Close. */
export const opensDialog = (r: CorrectionRefusal): boolean => !r.closeOnly && !r.unknown;

/** The bank lines' signed sum, debit positive: the figure the subtitle and the confirm quote ("−$84.12"). */
export const bankCents = (row: Pick<PostedRow, 'bankLines'>): bigint => -bankTargetCents(row);

export type CorrectionRefusal = {
  /** "Not saved." or, with no answer, "No answer." */
  lead: string;
  text: string;
  /** Only Close is offered. */
  closeOnly: boolean;
  /** Closing reads the page again. */
  reloads: boolean;
  /** The dialog line (bank lines first) whose category is marked, the words under it, and the footer hint. */
  line?: number;
  lineHelp?: string;
  hint?: string;
  /** The server did not answer: the list behind is read again. */
  unknown?: boolean;
};

export type RefusalContext = {
  entity: string;
  /** "JE-000221". */
  journalId: string;
  /** The custodial account's name, "Primary Checking". */
  /** Bank lines ahead of the manager's in the dialog: a 422's `line` (into the request's lines) is shown as this plus it. */
  bankCount?: number;
  /** "7255 Groceries" for a request line (1-based). */
  account: (requestLine: number) => string;
  /** The one-action change (D1): no answer closes, in its own words. */
  quick?: boolean;
};

const NOT_SAVED = 'Not saved.';
const TOO_MANY = 'Too many requests in the last minute. Wait a minute, then try again.';
const UNEXPECTED = 'Something went wrong on our side, so nothing was saved. Try again, and reload the page if it happens again.';

/** Ruling §4's table, each code to its drawn state. */
export function correctionRefusal(a: JournalAnswer, c: RefusalContext): CorrectionRefusal {
  const live = (text: string, more: Partial<CorrectionRefusal> = {}): CorrectionRefusal => ({ lead: NOT_SAVED, text, closeOnly: false, reloads: false, ...more });
  const dead = (text: string, more: Partial<CorrectionRefusal> = {}): CorrectionRefusal => ({ lead: NOT_SAVED, text, closeOnly: true, reloads: true, ...more });
  const { status, code } = a;

  if (status === 0)
    return c.quick
      ? { lead: 'No answer.', text: 'The server didn’t answer, so we can’t tell whether the category was changed. Close to see the entry on Posted before you try again.', closeOnly: true, reloads: false, unknown: true }
      : { lead: 'No answer.', text: 'The server didn’t answer, so we can’t tell whether the correction was saved. Check the entry on Posted before you try again.', closeOnly: false, reloads: false, unknown: true };
  if (status === 429) return c.quick ? dead(TOO_MANY, { reloads: false }) : live(TOO_MANY);
  if (status === 403) return dead(`You can no longer correct entries in ${c.entity}. Nothing changed.`);
  if (status === 404) return dead(`${c.entity} isn’t available to you now, so nothing was saved. Close to reload the page.`);
  if (status === 409 && code === 'already_corrected') {
    const by = a.by?.kind === 'member' ? a.by.name : 'Another manager';
    if (!a.at) return dead(`${c.journalId} has already been corrected, so it can’t be corrected again. Close to see the entry as it is now.`);
    return dead(`${by} corrected ${c.journalId} at ${clockTime(a.at)}, so it can’t be corrected again. Close to see the entry as it is now.`);
  }
  if (status === 409 && code === 'import_check')
    return live('A check on imported entries refused this correction as it was saved, so nothing changed. Your changes are still here: post again, or close and open the entry again to see it as it is now.');
  if (status === 422 && code === 'unchanged')
    return live('This correction matches the entry as it is, so nothing was saved. Change a category, an amount, a memo or the description and post again.');
  if (status === 422 && (code === 'inactive_account' || code === 'not_postable')) {
    const req = a.line ?? 1;
    const line = (c.bankCount ?? 0) + req;
    const named = c.account(req);
    const inactive = code === 'inactive_account';
    return live(
      inactive
        ? `Line ${line}’s category, ${named}, was made inactive after you opened this, so nothing changed. Choose another category and post again.`
        : `Line ${line}’s category, ${named}, can no longer take entries (it was changed after you opened this), so nothing changed. Choose another category and post again.`,
      {
        line,
        lineHelp: inactive ? `Inactive: ${named} takes no new entries. Choose another category.` : 'This category no longer takes entries. Choose another category.',
        hint: `Choose another category for line ${line} to post.`,
      },
    );
  }
  return live(UNEXPECTED);
}
