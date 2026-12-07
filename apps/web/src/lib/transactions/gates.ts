// The six checks as the dialog shows them, live: @poly/posting/checks decides and words them, the same table the server runs.
import { CHECK_TEXT, evaluate, PASS_TEXT, type CheckInput, type Gate as GateId } from '@poly/posting/checks';
import { lineCents, managerLines, type EditLine } from './edit';
import { unsupportedKind } from './list';
import type { Refusal } from './refusals';
import type { PostableAccount, ReviewRow } from './types';

export type Gate = { gate: GateId; pass: boolean; label: string; fix: string | null; /** Line numbers whose account control it marks. */ lines: number[] };

export type GateInput = {
  rows: ReviewRow[];
  lines: EditLine[];
  accounts: PostableAccount[];
  entity: string;
  role: 'viewer' | 'manager' | 'owner';
  refusal: Refusal | null;
};

/** G5's line for a row with no bank line to post to. */
function blockedFix(rows: ReviewRow[], entity: string): string | null {
  const row = rows.find((r) => r.blocked !== null);
  if (row?.blocked === 'unmapped_account') return `${row.source.accountName} isn’t linked to an account in ${entity}’s books yet. Link it on Custodial Accounts, then post.`;
  if (!row) return null;
  const kind = row.blocked === 'unsupported_account' ? unsupportedKind(row) : null;
  return kind ? `Transactions from ${kind} can’t be posted here.` : 'Can’t be posted yet.';
}

const BAD_AMOUNT = 'Enter an amount above $0.00, in dollars and cents.';

const checkRows = (rows: ReviewRow[]): CheckInput['rows'] =>
  rows.map((r) => ({ amount: r.amount, currency: r.currency, postedDate: r.postedDate, posted: false, mapped: r.blocked !== 'unmapped_account', bankAccountId: r.lockedAccount?.accountId ?? null }));

export function gatesFor({ rows, lines, accounts, entity, role, refusal }: GateInput): Gate[] {
  const sent = managerLines(lines);
  const input: CheckInput = { rows: checkRows(rows), lines: sent, postableAccountIds: accounts.map((a) => a.id), canPost: role !== 'viewer' };
  const context = {
    entityName: entity,
    rows: input.rows,
    lines: sent,
    bankAccountName: [...new Set(rows.map((r) => r.lockedAccount?.path.split(' › ').at(-1) ?? r.source.accountName))].join(', '),
    role: role === 'owner' ? ('owner' as const) : ('manager' as const),
  };
  // A line with no readable amount counts for nothing in the sum, so a balanced entry could still hold one.
  const unread = lines.some((l) => lineCents(l) === null);
  return evaluate(input).checks.map((check) => {
    let fix = check.pass
      ? null
      : ((check.gate === 'G5' ? blockedFix(rows, entity) : null) ?? (check.code && CHECK_TEXT[check.code]?.(check, context)) ?? 'Can’t be posted yet.');
    if (check.gate === 'G1' && fix === null && unread) fix = BAD_AMOUNT;
    if (refusal?.gate === check.gate) fix = refusal.gateFix ?? fix;
    return { gate: check.gate, pass: fix === null, label: PASS_TEXT[check.gate](context), fix, lines: check.gate === 'G2' ? (check.lines ?? []) : [] };
  });
}

const listed = (n: number[]) => (n.length === 2 ? `${n[0]} and ${n[1]}` : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`);

/** The footer's hint, which is also why Post is disabled. */
export function postHint({ rows, lines, gates, ticked }: { rows: ReviewRow[]; lines: EditLine[]; gates: Gate[]; ticked: boolean }): string {
  const failing = (id: GateId) => gates.find((g) => g.gate === id && !g.pass);
  const missing = lines.flatMap((l, i) => (l.account === '' ? [rows.length + i + 1] : []));
  if (missing.length) return missing.length === 1 ? `Choose an account for line ${missing[0]} to post.` : `Choose an account for lines ${listed(missing)} to post.`;
  if (failing('G1')) return 'Debits and credits must match to post.';
  if (rows.some((r) => /^0(\.0+)?$/.test(r.amount))) return '$0.00 from the bank, so it can’t be posted.';
  const first = gates.find((g) => !g.pass);
  if (first) return first.fix!;
  if (ticked) return 'The rule is created when you save or post.';
  return rows.length > 1 ? 'A group posts from here; it isn’t saved as a draft.' : '';
}
