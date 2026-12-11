// POLY-211f ruling §2.1 step 1 (shape) and SC9: what the hand-entry writers refuse BEFORE any statement is sent. The tx here throws on any use,
// so a refusal that reaches the database fails the test. Codes are the ruling's; the texts live on the routes, so only the code is pinned.
import { describe, expect, it } from 'vitest';
import * as ledger from './index.ts';

const tx = new Proxy({}, { get: () => { throw new Error('the writer touched the database before refusing'); } }) as never;
const E = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const L = (accountId: string, side: 'debit' | 'credit', amount: string, memo: string | null = null) => ({ accountId, side, amount, memo });
const two = [L(A, 'debit', '1.00'), L(B, 'credit', '1.00')];
const l = ledger as any;
const post = (o: Record<string, unknown> = {}) => l.postManualEntry(tx, E, { postingDate: '2026-01-15', description: 'x', lines: two, ...o });
const code = async (p: Promise<unknown>) => { try { await p; } catch (e: any) { return e.code; } return 'no refusal'; };

describe('postManualEntry shape (step 1)', () => {
  it('MANUAL_MAX_LINES is 50', () => expect(l.MANUAL_MAX_LINES).toBe(50));
  it.each([
    ['one line', { lines: [L(A, 'debit', '1.00')] }, 'too_few_lines'],
    ['51 lines', { lines: Array.from({ length: 51 }, (_, i) => L(A, i % 2 ? 'credit' : 'debit', '1.00')) }, 'too_many_lines'],
    ['unbalanced', { lines: [L(A, 'debit', '1.00'), L(B, 'credit', '0.99')] }, 'unbalanced'],
    ['a zero amount', { lines: [L(A, 'debit', '0.00'), L(B, 'credit', '0.00')] }, 'bad_amount'],
    ['three decimals', { lines: [L(A, 'debit', '1.005'), L(B, 'credit', '1.005')] }, 'bad_amount'],
    ['a negative amount', { lines: [L(A, 'debit', '-1.00'), L(B, 'credit', '-1.00')] }, 'bad_amount'],
    ['15 integer digits', { lines: [L(A, 'debit', '123456789012345.00'), L(B, 'credit', '123456789012345.00')] }, 'bad_amount'],
    ['not a calendar date', { postingDate: '2026-02-30' }, 'bad_date'],
    ['an empty description', { description: '' }, 'bad_text'],
    ['whitespace only', { description: '  \t ' }, 'bad_text'],
    ['501 characters', { description: 'x'.repeat(501) }, 'bad_text'],
    ['a control character', { description: 'a\u0000b' }, 'bad_text'],
    ['a bidi control', { description: 'a⁧b' }, 'bad_text'],
    ['500 x U+0958 (NFC grows it)', { description: 'क़'.repeat(500) }, 'bad_text'],
    ['an empty memo (null is the empty memo)', { lines: [L(A, 'debit', '1.00', ''), L(B, 'credit', '1.00')] }, 'bad_text'],
    ['a memo of 501', { lines: [L(A, 'debit', '1.00', 'm'.repeat(501)), L(B, 'credit', '1.00')] }, 'bad_text'],
  ])('%s is refused with %s before the database', async (_n, patch, c) => {
    expect(await code(post(patch))).toBe(c);
  });
  it('a 500-character description of single code points passes shape and then reaches the database (which the Proxy refuses)', async () => {
    await expect(post({ description: 'x'.repeat(500) })).rejects.toThrow('the writer touched the database');
  });
});

describe('the error classes (§2.1)', () => {
  it('LedgerForbidden carries code "forbidden"', () => {
    expect(new l.LedgerForbidden().code).toBe('forbidden');
  });
});
