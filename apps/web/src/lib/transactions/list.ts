// What the For review list shows and allows, from the rows alone (DESIGN § Reviewing and posting imported drafts).
import { tagName } from '../accounts/copy';
import { shortDate } from './format';
import { cents, money, signed } from './money';
import type { PostedRow, ReviewRow, RuleRef, Side } from './types';

export const GROUP_CAP = 200;
export const PART_SIZE = 100;

export const opposite = (amount: string): Side => (cents(amount) > 0n ? 'credit' : 'debit');

/** Why a row cannot post from the list, or null when it passes every check with one line of the manager's. */
export type NotReady = 'zero' | 'unmapped' | 'card_missing' | 'unsupported' | 'currency' | 'split' | 'split_unbalanced' | 'no_account' | 'unbalanced' | 'unknown' | null;

/** The signed difference debits − credits, in cents, of the bank line and the saved lines. */
export function difference(row: ReviewRow): bigint {
  if (row.proposal.kind !== 'saved') return 0n;
  return row.proposal.lines.reduce((sum, l) => sum + (l.side === 'debit' ? cents(l.amount) : -cents(l.amount)), cents(row.amount));
}

export function notReady(row: ReviewRow): NotReady {
  if (row.blocked !== null) return row.blocked === 'unmapped_account' ? 'unmapped' : row.blocked === 'card_account_missing' ? 'card_missing' : row.blocked === 'unsupported_account' ? 'unsupported' : 'unknown';
  if (row.currency !== 'USD') return 'currency';
  if (cents(row.amount) === 0n) return 'zero';
  const p = row.proposal;
  const held = row.ready ? null : 'unknown';
  if (p.kind === 'rule' || p.kind === 'provider_category') return held;
  if (p.kind === 'none') return 'no_account';
  if (p.lines.length > 1) return difference(row) === 0n ? 'split' : 'split_unbalanced';
  const [line] = p.lines;
  if (!line || line.accountId === null) return 'no_account';
  return difference(row) === 0n ? held : 'unbalanced';
}

export const rowName = (row: ReviewRow) => `${shortDate(row.postedDate)} · ${row.payee}`;
const amountText = (row: ReviewRow) => signed(cents(row.amount));
export const openLabel = (row: ReviewRow, verb: 'Review' | 'View') => `${verb} ${rowName(row)}, ${amountText(row)}`;

/** The one account a ready row posts to. */
export function readyPath(row: ReviewRow): string {
  if (row.proposal.kind === 'rule' || row.proposal.kind === 'provider_category') return row.proposal.path;
  if (row.proposal.kind === 'saved') return row.proposal.lines[0]?.path ?? '';
  return '';
}

export const postLabel = (row: ReviewRow) => `Post ${rowName(row)}, ${amountText(row)} to ${readyPath(row)}`;

/** A rule's name: the payee it was made from, or else its stored pattern, which the screen quotes and never re-capitalises. */
export const ruleName = (rule: RuleRef) => rule.displayName ?? rule.pattern;
export const ruleTag = (rule: RuleRef) => `Rule: ${rule.displayName ?? `“${rule.pattern}”`}`;

/** "a crypto exchange": the account types whose transactions have no bank line. Null for any other. */
export function unsupportedKind(row: ReviewRow): string | null {
  if (row.source.accountType === 'crypto_wallet') return 'a crypto exchange';
  return row.source.accountType === 'tax_authority' ? 'a tax authority account' : null;
}

/** The line that replaces the rule line on a row that can't be posted at all; null on any other row. */
export function cannotPost(row: ReviewRow, entity: string): string | null {
  switch (notReady(row)) {
    case 'zero':
      return '$0.00 from the bank, so it can’t be posted.';
    case 'unmapped':
      return `${row.source.accountName} isn’t linked to an account in ${entity}’s books yet, so it can’t be posted.`;
    case 'card_missing':
      return `${row.source.accountName} — ${row.source.institution} has no liability account in ${entity}’s books, so it can’t be posted.`;
    case 'unsupported': {
      const kind = unsupportedKind(row);
      return kind ? `From ${kind}, so it can’t be posted here.` : 'Can’t be posted yet.';
    }
    case 'unknown':
      return 'Can’t be posted yet.';
    case 'currency':
      return `Only US dollars can be posted; this is in ${row.currency}.`;
    default:
      return null;
  }
}

/** What Posted names: the account every one of the entry's lines uses, or null when they use more than one. */
export function postedPath(row: PostedRow): string | null {
  const [first] = row.lines;
  return first && row.lines.every((l) => l.accountId === first.accountId) ? first.path : null;
}

/** The tax treatments a Posted row shows under its category: the one line's, or a split's joined by " · ". Empty for an account that is not a category. */
export function postedTags(row: PostedRow): string[] {
  const names = row.lines.flatMap((l) => (l.taxTag ? [tagName(l.taxTag) ?? l.taxTag] : []));
  return [...new Set(names)];
}

/** The line under a Posted row's category: "7100 · Not deductible" when every line uses one account (as the pencil row reads), else a split's treatments. */
export function postedTagLine(row: PostedRow): string {
  const number = postedPath(row) !== null ? row.lines[0]!.number : null;
  return [...(number ? [number] : []), ...postedTags(row)].join(' · ');
}

/** The line under a split, or under a saved line that doesn't balance. A viewer is told the fact, never what to do about it. */
export function rowNote(row: ReviewRow, canPost = true): string | null {
  switch (notReady(row)) {
    case 'split':
      return canPost ? 'A split posts from Review.' : null;
    case 'split_unbalanced':
    case 'unbalanced':
      return `Out of balance by ${money(difference(row))}.${canPost ? ' Review it to finish.' : ''}`;
    default:
      return null;
  }
}

/** "Stripe Payout needs an account" */
function skipClause(row: ReviewRow): string {
  switch (notReady(row)) {
    case 'zero':
      return `${row.payee} is $0.00, which can’t be posted`;
    case 'split':
    case 'split_unbalanced':
      return `${row.payee} is a split, which posts from Review`;
    case 'unbalanced':
      return `${row.payee} is out of balance`;
    case 'unmapped':
      return `${row.payee} isn’t linked to the books yet`;
    case 'card_missing':
      return `${row.payee} is from a card with no liability account`;
    case 'unsupported': {
      const kind = unsupportedKind(row);
      return kind ? `${row.payee} is from ${kind}` : `${row.payee} can’t be posted yet`;
    }
    case 'currency':
    case 'unknown':
      return `${row.payee} can’t be posted yet`;
    default:
      return `${row.payee} needs an account`;
  }
}

export const skippedSentence = (rows: ReviewRow[]) => `${rows.map(skipClause).join('; ')}.`;

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Why the selection cannot be grouped: the bold sentence and the one after it; null when it can. */
export function groupProblem(rows: ReviewRow[]): { lead: string; rest: string } | null {
  const dates = [...new Set(rows.map((r) => r.postedDate))].sort();
  if (dates.length > 1) {
    const span = dates.length === 2 ? `${shortDate(dates[0]!)} and ${shortDate(dates[1]!)}` : `${shortDate(dates[0]!)} to ${shortDate(dates.at(-1)!)}`;
    return {
      lead: `These are from ${WORDS[dates.length] ?? dates.length} bank dates, ${span}.`,
      rest: 'An entry has one date, so group transactions from one date at a time.',
    };
  }
  if (rows.length > GROUP_CAP) {
    return {
      lead: `A group holds at most ${GROUP_CAP} transactions, and ${rows.length} are selected.`,
      rest: 'Clear some to group the rest, or post them as separate entries.',
    };
  }
  return null;
}

export const entries = (n: number) => (n === 1 ? '1 entry' : `${n} entries`);

export function inParts<T>(items: T[], size = PART_SIZE): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size));
  return parts;
}
