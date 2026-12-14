// Post N entries: the parts, where it stops, and the one summary (DESIGN § Posting many; ruling RR6).
import { entries, inParts, notReady } from './list';
import { shortDate } from './format';
import { cents, signed } from './money';
import { journalId, type Answer, type RowResult } from './requests';
import { BEFORE_OPENING_TEXT } from '@poly/posting/checks';
import type { ReviewRow } from './types';

export type Stop = 'rate' | 'role' | 'server';

export type Run = { selected: ReviewRow[]; skipped: ReviewRow[]; sent: ReviewRow[]; results: RowResult[]; stopped: Stop | null };

/**
 * Sends the ready rows in parts of 100, each after the previous answer. It stops at the first part refused as a whole, whose
 * result carries a role change, or that the server did not finish; it sends nothing after it and never retries.
 */
export async function postMany(selected: ReviewRow[], send: (part: ReviewRow[]) => Promise<Answer>, progress: (done: number) => void = () => {}): Promise<Run> {
  const sent = selected.filter((r) => notReady(r) === null);
  const run: Run = { selected, skipped: selected.filter((r) => notReady(r) !== null), sent, results: [], stopped: null };
  let done = 0;
  for (const part of inParts(sent)) {
    const a = await send(part);
    if (a.status !== 200 || !a.results) {
      run.stopped = a.status === 429 ? 'rate' : a.status === 403 ? 'role' : 'server';
      break;
    }
    run.results.push(...a.results);
    done += part.length;
    progress(done);
    // `not_attempted` alone is the server running out of its time for the part, not a change of role.
    const role = a.results.some((r) => r.code === 'not_manager');
    if (role || a.results.some((r) => r.status === 'not_attempted')) {
      run.stopped = role ? 'role' : 'server';
      break;
    }
  }
  return run;
}

export type Banner = {
  /** The bold opening. */
  lead: string;
  rest: string;
  lines: string[];
  posted: number;
  /** The rows still in the list, which stay selected. */
  left: string[];
};

/** The poster's name as the server sends it, or "another manager". */
function poster(by: unknown): string {
  if (typeof by === 'string') return by;
  const name = (by as { name?: unknown } | null | undefined)?.name;
  return typeof name === 'string' ? name : 'another manager';
}

/** A row the server returned as needing review, in the words of the check it named. */
const NAMED: Record<string, string> = {
  unbalanced: 'doesn’t balance. Review it to fix the lines.',
  no_account: 'needs an account.',
  bank_line_mismatch: 'has a bank line that no longer matches the bank. Review it again.',
  unmapped_account: 'isn’t linked to the books yet.',
  before_opening: BEFORE_OPENING_TEXT,
};
const UNNAMED = 'a check didn’t pass. Review it to see which.';

function reason(row: ReviewRow, result: RowResult | undefined): string {
  switch (result?.status) {
    case 'changed':
      return 'changed since you loaded the page. Review it again.';
    case 'already_posted':
      return `already posted by ${poster(result.postedBy)}${result.journalNumber ? ` as ${journalId(result.journalNumber)}` : ''}.`;
    case 'not_attempted':
      return 'not attempted: posting stopped because your role changed.';
    case 'failed':
      return 'not posted: something went wrong on our side. Post it again.';
    case 'needs_review':
      if (result.code === 'in_hand_range') return `dated before ${row.source.accountName}’s feed start, which moved after this page loaded, so it can’t post. Those days are kept by hand; its line in the list says so.`;
      return NAMED[result.code ?? ''] ?? UNNAMED;
  }
  switch (notReady(row)) {
    case 'zero':
      return '$0.00, so it can’t be posted.';
    case 'split':
    case 'split_unbalanced':
      return 'a split, so it posts from Review.';
    case 'no_account':
      return NAMED.no_account!;
    case 'unbalanced':
      return NAMED.unbalanced!;
    case 'unmapped':
      return NAMED.unmapped_account!;
    default:
      return UNNAMED;
  }
}

export function banner(run: Run, entity: string): Banner {
  const byId = new Map(run.results.map((r) => [r.rawTransactionId, r]));
  const posted = run.results.filter((r) => r.status === 'posted');
  const ids = posted.flatMap((r) => (r.journalNumber ? [journalId(r.journalNumber)] : [])).sort((a, b) => a.length - b.length || a.localeCompare(b));
  const range = ids.length === 0 ? '' : ids.length === 1 ? `, ${ids[0]}` : `, ${ids[0]} to ${ids.at(-1)}`;
  const postedIds = new Set(posted.map((r) => r.rawTransactionId));
  const left = run.selected.filter((r) => !postedIds.has(r.rawTransactionId));
  // A row the books refuse (before_opening) cannot be selected again, so it is still here but does not stay selected.
  const held = (r: ReviewRow) => ['before_opening', 'in_hand_range'].includes(byId.get(r.rawTransactionId)?.code ?? '');
  const base = { posted: posted.length, left: left.filter((r) => !held(r)).map((r) => r.rawTransactionId) };

  if (run.stopped) {
    const unsent = run.sent.filter((r) => !byId.has(r.rawTransactionId) || byId.get(r.rawTransactionId)!.status === 'not_attempted').length;
    const why = {
      rate: ['too many requests in the last minute.', `The other ${unsent} were not attempted; they are still here and stay selected. Wait a minute, then post them.`],
      role: [`you can no longer post in ${entity}.`, `The other ${unsent} were not attempted.`],
      server: ['the server didn’t answer.', `The other ${unsent} were not attempted; they are still here and stay selected. Try again.`],
    }[run.stopped];
    const lead = posted.length === 0 ? 'Nothing was posted.' : `Posted ${posted.length} of ${entries(run.sent.length)}${range}. Posting stopped:`;
    return { ...base, lead, rest: `${why[0]} ${why[1]}`, lines: [] };
  }
  const lines = left.map((r) => `${shortDate(r.postedDate)} · ${r.payee} · ${signed(cents(r.amount))}: ${reason(r, byId.get(r.rawTransactionId))}`);
  const lead = posted.length === 0 ? 'Nothing was posted.' : `Posted ${posted.length} of ${run.selected.length} selected${range}.`;
  const stays = left.filter((r) => !held(r)).length;
  const here = `${left.length} ${left.length === 1 ? 'is' : 'are'} still here`;
  const rest = left.length === 0 ? '' : stays === 0 ? `${here}:` : stays === left.length ? `${here} and ${left.length === 1 ? 'stays' : 'stay'} selected:` : `${here} and ${stays} ${stays === 1 ? 'stays' : 'stay'} selected:`;
  return { ...base, lead, rest, lines };
}
