// POLY-191e: the review screen's rules, from DESIGN § Reviewing and posting imported drafts. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { banner, postMany } from './bulk';
import { emptyLine, openingLines } from './edit';
import { gatesFor, postHint } from './gates';
import { cannotPost, groupProblem, notReady, postedPath, postedTagLine, rowNote, ruleTag, skippedSentence } from './list';
import { typedCents } from './money';
import { refusalOf } from './refusals';
import { postInline, type Answer } from './requests';
import type { PostedRow, ReviewRow } from './types';

const rule = { ruleId: 'r1', ruleVersion: 1, accountId: 'exp', path: 'Expenses', number: '7250', taxTag: null };
const ref = { ...rule, pattern: 'office supply co.', displayName: 'Office Supply Co.' };
const row = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  rawTransactionId: 'a',
  adjustmentMatch: null, beforeOpening: null, held: null,
  postedDate: '2026-09-12',
  payee: 'Office Supply Co.',
  amount: '-84.20',
  currency: 'USD',
  source: { custodialAccountId: 'c1', accountName: 'Primary Checking', institution: 'Bank Y', provider: 'plaid', accountType: 'checking' },
  lockedAccount: { accountId: 'cash', path: 'Assets › Cash and cash equivalents › Bank Y checking' },
  memo: null,
  draftVersion: 0,
  rule: ref,
  proposal: { kind: 'rule', ...rule },
  ready: true,
  blocked: null,
  bankCategory: null,
  bank: { description: 'OFFICE SUPPLY CO', reference: null, importedAt: '2026-09-12T09:41:00.000Z' },
  ...over,
});
const line = (side: 'debit' | 'credit', amount: string, accountId: string | null = 'exp') => ({ side, amount, accountId, memo: null, path: 'Expenses', number: '7250', taxTag: null });
const saved = (...lines: ReturnType<typeof line>[]): Partial<ReviewRow> => ({ proposal: { kind: 'saved', draftVersion: 2, lines } });

describe('which rows post from the list', () => {
  it('a rule row and a balanced one-line draft are ready  [red if: either loses its Post]', () => {
    expect(notReady(row())).toBeNull();
    expect(notReady(row(saved(line('debit', '84.20'))))).toBeNull();
  });
  it('no account, a split, out of balance and $0.00 are not  [red if: any of them gets a row Post]', () => {
    expect(notReady(row({ proposal: { kind: 'none', quiet: null }, rule: null }))).toBe('no_account');
    expect(notReady(row(saved(line('debit', '84.20', null))))).toBe('no_account');
    expect(notReady(row(saved(line('debit', '80.00'), line('debit', '4.20'))))).toBe('split');
    expect(rowNote(row(saved(line('debit', '80.00'), line('debit', '1.00'))))).toBe('Out of balance by $3.20. Review it to finish.');
    expect(notReady(row({ amount: '0.00' }))).toBe('zero');
  });
  it('the skipped rows are named as drawn  [red if: the wording drifts]', () => {
    const rows = [row({ payee: 'Stripe Payout', proposal: { kind: 'none', quiet: null } }), row({ payee: 'Acme Consulting', ...saved(line('debit', '80.00'), line('debit', '4.20')) })];
    expect(skippedSentence(rows)).toBe('Stripe Payout needs an account; Acme Consulting is a split, which posts from Review.');
  });
});

describe('what a row says when it cannot post', () => {
  it('names an unlinked account and a foreign currency  [red if: the row says only that it needs an account]', () => {
    const unlinked = row({ blocked: 'unmapped_account', ready: false, lockedAccount: null, source: { custodialAccountId: null, accountName: 'Primary Checking', institution: 'Bank Y', provider: 'plaid', accountType: null } });
    expect(cannotPost(unlinked, 'Family Trust')).toBe('Primary Checking isn’t linked to an account in Family Trust’s books yet, so it can’t be posted.');
    expect(cannotPost(row({ currency: 'EUR' }), 'Family Trust')).toBe('Only US dollars can be posted; this is in EUR.');
    expect(cannotPost(row(), 'Family Trust')).toBeNull();
  });
  it('names a wallet or a tax authority account from the server’s reason  [red if: the screen derives it, or says only that it can’t post]', () => {
    const wallet = (accountType: 'crypto_wallet' | 'tax_authority') =>
      row({ blocked: 'unsupported_account', ready: false, lockedAccount: null, source: { ...row().source, accountType } });
    expect(cannotPost(wallet('crypto_wallet'), 'Family Trust')).toBe('From a crypto exchange, so it can’t be posted here.');
    expect(skippedSentence([wallet('tax_authority')])).toBe('Office Supply Co. is from a tax authority account.');
    expect(refusalOf({ status: 422, code: 'gate_failed', gate: 'G5' }, { entity: 'Family Trust', action: 'post', group: false, blockedRow: wallet('crypto_wallet') }).text).toBe(
      'Transactions from a crypto exchange can’t be posted here, so nothing was posted.',
    );
  });
  it('a rule with no source payee shows its stored pattern quoted  [red if: it is re-capitalised or unquoted]', () => {
    expect(ruleTag({ ...ref, displayName: null })).toBe('Rule: “office supply co.”');
    expect(ruleTag(ref)).toBe('Rule: Office Supply Co.');
  });
});

describe('what the routes are sent', () => {
  it('a row’s own Post carries its basis and the one line it shows  [red if: it posts as a dialog post, with no basis]', async () => {
    let body: unknown;
    await postInline('e', row(), async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return new Response('{"status":"posted","journalNumber":"216"}', { status: 200 });
    });
    expect(body).toEqual({
      rows: [{ rawTransactionId: 'a', draftVersion: 0, amount: '-84.20', postedDate: '2026-09-12', basis: { kind: 'rule', ruleId: 'r1', ruleVersion: 1, accountId: 'exp' } }],
      lines: [{ accountId: 'exp', side: 'debit', amount: '84.20', memo: null }],
    });
  });
});

describe('what Posted names, and what a viewer is told', () => {
  const entry = (...lines: ReturnType<typeof line>[]) => ({ lines }) as unknown as PostedRow;
  const elsewhere = { ...line('debit', '1.00', 'sus'), path: 'Assets › Suspense' };
  it('names the one account a split or group uses, and none when there are two  [red if: it counts lines]', () => {
    expect(postedPath(entry(line('debit', '1.00'), line('debit', '2.00')))).toBe('Expenses');
    expect(postedPath(entry(line('debit', '1.00'), elsewhere))).toBeNull();
  });
  it('puts the account code before the treatment on a grouped or viewer row, as the pencil row reads (POLY-218 F5)  [red if: "Not deductible" alone]', () => {
    const tagged = { ...line('debit', '1.00'), number: '7100', taxTag: 'not_deductible' } as unknown as ReturnType<typeof line>;
    expect(postedTagLine(entry(tagged, { ...tagged, amount: '2.00' }))).toBe('7100 · Not deductible');
    expect(postedTagLine(entry(line('debit', '1.00')))).toBe('7250');
    expect(postedTagLine(entry(tagged, elsewhere))).toBe('Not deductible');
  });
  it('tells a manager, and not a viewer, that a split posts from Review  [red if: a viewer is sent to post]', () => {
    const split = row(saved(line('debit', '80.00'), line('debit', '4.20')));
    expect(rowNote(split, true)).toBe('A split posts from Review.');
    expect(rowNote(split, false)).toBeNull();
  });
});

describe('grouping', () => {
  it('refuses more than one bank date and more than 200  [red if: either cap goes]', () => {
    expect(groupProblem([row(), row({ postedDate: '2026-09-11' })])?.lead).toBe('These are from two bank dates, Sep 11 and Sep 12.');
    expect(groupProblem(Array.from({ length: 201 }, () => row()))?.lead).toBe('A group holds at most 200 transactions, and 201 are selected.');
    expect(groupProblem(Array.from({ length: 200 }, () => row()))).toBeNull();
  });
});

describe('the dialog', () => {
  const gates = (rows: ReviewRow[], lines = openingLines(rows)) => gatesFor({ rows, lines, accounts: [{ id: 'exp', number: '5', path: 'Expenses', class: 'expense', taxTag: null, contra: false, normalSide: 'debit', groupNumber: '5', groupName: 'Expenses', depth: 0, parentId: 'root' }] /* POLY-209 type-only: groupNumber, groupName, depth; POLY-215, POLY-262: type-only fixture change */, entity: 'Family Trust', role: 'manager', refusal: null });
  it('a rule row opens passing all six  [red if: the opening line is on the wrong side]', () => {
    expect(gates([row()]).map((g) => g.pass)).toEqual([true, true, true, true, true, true]);
  });
  it('a row with no category fails G2 with what the money was for  [red if: the fix line drifts]', () => {
    const g2 = gates([row({ amount: '1500.00', proposal: { kind: 'none', quiet: null }, rule: null })])[1]!;
    expect(g2.fix).toBe('Line 2 needs a category. Choose what this $1,500.00 was for.');
  });
  it('an amount is dollars and cents above $0.00  [red if: an exponent, a third place or zero is read]', () => {
    expect(typedCents('1,500.00')).toBe(150000n);
    expect(typedCents('0.01')).toBe(1n);
    for (const bad of ['0', '-1', '0.001', '1e3', 'NaN', '1,50', '100000000000000']) expect(typedCents(bad), bad).toBeNull();
  });
});

describe('a row’s own Post or save, refused because the row changed (POLY-218)', () => {
  const ctx = { entity: 'Family Trust', group: false, payee: 'Whole Foods Market', inline: true };
  it('reads the drawn toast text, which says Review and never Close  [red if: the dialog’s "Close and open it again"]', () => {
    for (const code of ['changed', 'stale']) {
      expect(refusalOf({ status: 409, code }, { ...ctx, action: 'post' })).toMatchObject({ lead: 'Not posted.', text: 'Whole Foods Market changed since you loaded the page, so nothing was posted. Review it again.' });
    }
    expect(refusalOf({ status: 404, code: null }, { ...ctx, action: 'save' }).text).toBe('Whole Foods Market changed since you loaded the page, so nothing was saved. Review it again.');
  });
  it('leaves the dialog’s text as it is  [red if: the dialog loses Close]', () => {
    expect(refusalOf({ status: 409, code: 'changed' }, { ...ctx, inline: false, action: 'save' }).text).toMatch(/Close and open it again/);
  });
});

const many1 = () => [row({ rawTransactionId: 'r0' })];
describe('before_opening (POLY-216 R10)', () => {
  const note = 'Primary Checking has an opening balance dated on or after this transaction, which already counts it, so nothing was saved. To post it, use Correct entry on the opening balance with an earlier date.';
  const ctx = { entity: 'Family Trust', group: false, account: 'Primary Checking' };
  it('Review and post, and a row’s Post: the 409 reads the drawn note, Close only, with the account named  [red if: the generic changed-since text]', () => {
    for (const action of ['post', 'save'] as const) {
      const r = refusalOf({ status: 409, code: 'before_opening' }, { ...ctx, action });
      expect(r.lead).toBe(action === 'post' ? 'Not posted.' : 'Not saved.');
      expect(r.text).toBe(note);
      expect(r.closeOnly).toBe(true);
    }
  });
  it('offers no Review action: the row’s toast carries only the note  [red if: the toast offers Review]', () => {
    expect(refusalOf({ status: 409, code: 'before_opening' }, { ...ctx, action: 'post' }).noAction).toBe(true);
    expect(refusalOf({ status: 409, code: 'already_posted' }, { ...ctx, action: 'post' }).noAction).toBeUndefined();
  });
  it('wins over the group 409 text  [red if: a group post reads "changed since you opened this group"]', () => {
    expect(refusalOf({ status: 409, code: 'before_opening' }, { ...ctx, action: 'post', group: true }).text).toBe(note);
  });
  it('Post selected: the row comes back needing review and its banner line says why  [red if: the generic check text]', async () => {
    const run = await postMany(many1(), async (part) => ({ status: 200, code: null, results: part.map((r) => ({ rawTransactionId: r.rawTransactionId, status: 'needs_review', gate: 'G3', code: 'before_opening' })) }));
    expect(banner(run, 'Family Trust').rest).toBe('1 is still here:');
    expect(banner(run, 'Family Trust').left).toEqual([]);
    expect(banner(run, 'Family Trust').lines).toEqual(['Sep 12 · Office Supply Co. · −$84.20: dated on or before the account’s opening balance, so it can’t post. Its line in the list says how to fix it.']);
  });
});

describe('Post selected: the count clause', () => {
  const run = async (codes: (string | null)[]) => {
    const rows = codes.map((_, i) => row({ rawTransactionId: `r${i}` }));
    const r = await postMany(rows, async (part) => ({ status: 200, code: null, results: part.map((x, i) => ({ rawTransactionId: x.rawTransactionId, status: 'needs_review', code: codes[i] ?? 'bank_line_mismatch' })) }));
    return banner(r, 'Family Trust').rest;
  };
  it('all can stay selected: "N are still here and stay selected:"  [red if: the verb or the count changes]', async () => {
    expect(await run([null, null, null])).toBe('3 are still here and stay selected:');
    expect(await run([null])).toBe('1 is still here and stays selected:');
  });
  it('none can: "N are still here:"', async () => {
    expect(await run(['before_opening', 'before_opening', 'before_opening'])).toBe('3 are still here:');
    expect(await run(['before_opening'])).toBe('1 is still here:');
  });
  it('some can: "N are still here and K stay selected:"', async () => {
    expect(await run(['before_opening', null, null])).toBe('3 are still here and 2 stay selected:');
    expect(await run(['before_opening', 'before_opening', null])).toBe('3 are still here and 1 stays selected:');
  });
});

describe('posting many', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => row({ rawTransactionId: `r${i}` }));
  const ok = (part: ReviewRow[], from: number): Answer => ({ status: 200, code: null, results: part.map((r, i) => ({ rawTransactionId: r.rawTransactionId, status: 'posted', journalNumber: String(from + i) })) });
  it('says why a row the server held back or failed on is still here  [red if: a placeholder, or another check’s words]', async () => {
    const outcomes = [{ status: 'failed' }, { status: 'needs_review', code: 'bank_line_mismatch' }, { status: 'needs_review' }];
    const run = await postMany(many(3), async (part) => ({ status: 200, code: null, results: part.map((r, i) => ({ rawTransactionId: r.rawTransactionId, ...outcomes[i]! })) }));
    const b = banner(run, 'Family Trust');
    expect(b.lines).toEqual([
      'Sep 12 · Office Supply Co. · −$84.20: not posted: something went wrong on our side. Post it again.',
      'Sep 12 · Office Supply Co. · −$84.20: has a bank line that no longer matches the bank. Review it again.',
      'Sep 12 · Office Supply Co. · −$84.20: a check didn’t pass. Review it to see which.',
    ]);
    expect(b.left).toEqual(['r0', 'r1', 'r2']);
  });
  it('a part the server did not finish stops as a server stop, and only a lost role says role  [red if: running out of time reads as a role change]', async () => {
    const cut = (last: { status: string; code?: string }) =>
      postMany(many(2), async (part) => ({ status: 200, code: null, results: [ok(part, 216).results![0]!, { rawTransactionId: part[1]!.rawTransactionId, ...last }] }));
    expect((await cut({ status: 'not_attempted' })).stopped).toBe('server');
    expect((await cut({ status: 'needs_review', code: 'not_manager' })).stopped).toBe('role');
  });
  it('sends parts of 100 and stops at a 429 without retrying  [red if: a later part is sent or the refused one resent]', async () => {
    const sizes: number[] = [];
    const run = await postMany(many(240), async (part) => {
      sizes.push(part.length);
      return sizes.length === 1 ? ok(part, 220) : { status: 429, code: 'too_many' };
    });
    expect(sizes).toEqual([100, 100]);
    const b = banner(run, 'Family Trust');
    expect(`${b.lead} ${b.rest}`).toBe(
      'Posted 100 of 240 entries, JE-000220 to JE-000319. Posting stopped: too many requests in the last minute. The other 140 were not attempted; they are still here and stay selected. Wait a minute, then post them.',
    );
    expect(b.left).toHaveLength(140);
  });
  it('names every row left behind and its reason  [red if: a skipped row drops out of the summary]', async () => {
    const selected = [row({ rawTransactionId: 'x' }), row({ rawTransactionId: 'y', payee: 'Stripe Payout', proposal: { kind: 'none', quiet: null } })];
    const b = banner(await postMany(selected, async (part) => ok(part, 216)), 'Family Trust');
    expect(b.lead).toBe('Posted 1 of 2 selected, JE-000216.');
    expect(b.lines).toEqual(['Sep 12 · Stripe Payout · −$84.20: needs an account.']);
  });
});

describe('the footer hint for lines with no category', () => {
  const bare = row({ proposal: { kind: 'none', quiet: null }, amount: '-61.08', ready: false, bankCategory: null });
  const hint = (lines: ReturnType<typeof emptyLine>[]) => postHint({ rows: [bare], lines, gates: [], ticked: false });
  const amt = (l: ReturnType<typeof emptyLine>, v: string) => ((l.debit = v), l);
  it('names the line and what to choose, by how many are empty  [red if: the amount or the line number is wrong, or the list reads with an Oxford comma]', () => {
    expect(hint([amt(emptyLine(), '61.08')])).toBe('Choose a category for line 2 to post.');
    expect(hint([amt({ ...emptyLine(), account: 'exp' }, '40.00'), amt(emptyLine(), '21.08')])).toBe('Choose a category for line 3 to post.');
    expect(hint([emptyLine(), emptyLine()])).toBe('Choose a category for lines 2 and 3 to post.');
    expect(hint([emptyLine(), { ...emptyLine(), account: 'exp' }, emptyLine(), emptyLine()])).toBe('Choose a category for lines 2, 4 and 5 to post.');
  });
});
