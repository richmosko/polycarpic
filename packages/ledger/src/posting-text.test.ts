// POLY-191f: the ledger refuses hidden characters before it touches the database (ruling §3, §8 B), and maps the journal's own
// refusals to their gate (addendum 9 and RR5). No database here: a transaction that is touched throws.
import { describe, expect, it } from 'vitest';
import { journalRefusalGate, postEntry } from './index.ts';

const E = '00000000-0000-4000-8000-000000000001';
const A = '00000000-0000-4000-8000-000000000002';
const tx = { execute: () => { throw new Error('the database was reached'); } } as never;
const entry = (description: string, memo?: string) => ({
  entityId: E, postingDate: '2026-01-12', description, sourceRef: 'import' as const, // POLY-216 SC8
  lines: [{ accountId: A, currency: 'USD', nativeAmount: '1.00', baseAmount: '1.00', ...(memo === undefined ? {} : { memo }) }, { accountId: A, currency: 'USD', nativeAmount: '-1.00', baseAmount: '-1.00' }],
});
const refusedAs = async (p: Promise<unknown>) => p.then(() => 'posted', (e: any) => [e.name, e.code ?? '', e.message]);
const BAD = ['LedgerInputError', 'bad_text', 'description and memo take no control or bidirectional characters'];

describe('postEntry refuses hidden characters', () => {
  const POINTS = [0x01, 0x1f, 0x7f, 0x9f, 0x061c, 0x200e, 0x200f, 0x202a, 0x202e, 0x2066, 0x2069].map((n) => String.fromCodePoint(n));
  it('in the description and in a line memo, one case per range  [red if: only the database refuses them]', async () => {
    for (const c of POINTS) {
      expect(await refusedAs(postEntry(tx, entry(`a${c}b`))), `description U+${c.codePointAt(0)!.toString(16)}`).toEqual(BAD);
      expect(await refusedAs(postEntry(tx, entry('fine', `a${c}b`))), `memo U+${c.codePointAt(0)!.toString(16)}`).toEqual(BAD);
    }
  });
  it('plain non-ASCII text passes the check and goes on to the database', async () => {
    expect(await refusedAs(postEntry(tx, entry('Café — =1+1', 'Assets › Cash')))).toEqual(['Error', '', 'the database was reached']);
  });
});

describe('journalRefusalGate (RR5)', () => {
  const U = '3f2b8c1e-9d4a-4e6b-8a57-0c1d2e3f4a5b';
  const pg = (code: string, message: string, constraint?: string) => Object.assign(new Error(message), { code, constraint });
  const rows: [string, Error, { gate: string; code?: string } | null][] = [
    ['fewer than two lines', pg('23514', `journal entry ${U} has fewer than two lines`), { gate: 'G1' }],
    ['not balanced', pg('23514', `journal entry ${U} is not balanced`), { gate: 'G1' }],
    ['line account FK', pg('23503', 'insert or update violates foreign key constraint', 'journal_line_account_fk'), { gate: 'G2' }],
    ['dates differ', pg('23514', `journal entry ${U} date differs from its raw transactions`), { gate: 'G3', code: 'dates_differ' }],
    ['no draft', pg('23514', `journal entry ${U} is linked to no draft`), { gate: 'G4', code: 'already_posted' }],
    ['not marked imported', pg('23514', `journal entry ${U} links drafts but is not marked imported`), { gate: 'G4', code: 'already_posted' }],
    ['no custodial account', pg('23514', `raw transaction ${U} has no custodial account`), { gate: 'G5', code: 'unmapped_account' }],
    // POLY-65 Addendum 4 (A): a card with no (or more than one) liability account has its own text and code, not the unlinked row's
    ['no card account', pg('23514', `raw transaction ${U} has no card account`), { gate: 'G5', code: 'card_account_missing' }],
    ['custodial leg', pg('23514', `journal entry ${U} custodial leg does not match its raw transactions`), { gate: 'G5', code: 'bank_line_mismatch' }],
    ['untouched custodial', pg('23514', `journal entry ${U} posts to a custodial account its raw transactions do not touch`), { gate: 'G5', code: 'bank_line_mismatch' }],
    ['entry RLS', pg('42501', 'new row violates row-level security policy for table "journal_entry"'), { gate: 'G6', code: 'not_manager' }],
    ['line RLS', pg('42501', 'new row violates row-level security policy for table "journal_line"'), { gate: 'G6', code: 'not_manager' }],
    ['posting date', pg('23514', 'posting date not allowed'), { gate: 'G6' }],
    // never G6, never anything: a 500
    ['an unlisted 42501', pg('42501', 'permission denied for table journal_entry'), null],
    ['no signed-in user', pg('42501', 'journal entries need a signed-in user'), null],
    ['an unlisted 23514', pg('23514', 'new row violates check constraint "journal_line_memo_text_check"', 'journal_line_memo_text_check'), null],
    ['a listed text under another SQLSTATE', pg('XX000', `journal entry ${U} is not balanced`), null],
    ['a listed text with more around it', pg('23514', `journal entry ${U} is not balanced, said a payee`), null],
    ['not an error', 'journal entry is not balanced' as never, null],
  ];
  it('maps each listed refusal to its gate, and nothing else  [red if: any 42501 reads as "not a manager"]', () => {
    for (const [label, err, want] of rows) {
      const got = journalRefusalGate(err);
      if (want === null) expect(got, label).toBeNull();
      else {
        expect(got, label).toMatchObject(want);
        expect(typeof got!.code, label).toBe('string');
      }
    }
  });
});
