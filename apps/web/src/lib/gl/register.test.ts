import { describe, expect, it } from 'vitest';
import type { AccountRegister, EntryLeg, LedgerEntry, RegisterRow } from '@poly/ledger/chart';
import { blocksOf, debitFirst, headOf, registerLinkLine, legAmount, parentsOf, postedByText, registerFigure, rowDate, statusOf, yearLine } from './register';

const acct = (o: Partial<AccountRegister['account']> = {}): AccountRegister['account'] => ({
  id: 'a',
  number: '1100-001',
  name: 'Bank Y checking',
  path: 'Assets › Cash and cash equivalents › Bank Y checking',
  class: 'asset',
  normalSide: 'debit',
  contra: false,
  inactive: false,
  custodial: null,
  ...o,
});
const reg = (o: Partial<AccountRegister> = {}): AccountRegister => ({ account: acct(), asOf: '2026-09-12', balance: '17634.75', rows: [], page: 1, size: 25, total: 30, ...o });
const row = (o: Partial<RegisterRow> = {}): RegisterRow => ({
  entryId: 'e',
  journalNumber: '214',
  postingDate: '2026-09-12',
  description: 'Client Payment',
  status: 'posted',
  debit: '2400.00',
  credit: '0.00',
  balance: '17634.75',
  lastOfYear: false,
  link: null,
  ...o,
});

describe('register head', () => {
  it('a balance-sheet account (the drawing)', () => {
    expect(headOf(reg())).toEqual({ eyebrow: 'Balance', figure: '$17,634.75', side: null, sub: '1100-001 · Assets › Cash and cash equivalents · as of Sep 12, 2026', count: '30 entries, newest first' });
  });
  it('an expense account reads the year to date', () => {
    const h = headOf(reg({ account: acct({ number: '7105', name: 'Rent', path: 'Non-deductible living expenses › Bills & Utilities › Rent', class: 'expense' }), balance: '19460.00', total: 23 }));
    expect(h.eyebrow).toBe('Year to date');
    expect(h.sub).toBe('7105 · Non-deductible living expenses › Bills & Utilities · year to date, Jan 1 – Sep 12, 2026');
    expect(h.count).toBe('23 entries, newest first; the balance restarts each Jan 1');
  });
  it('a contra account on its own side', () => {
    const h = headOf(reg({ account: acct({ number: '1000-002', name: 'Accumulated depreciation – Sailboat', path: 'Assets › Accumulated depreciation – Sailboat', contra: true, normalSide: 'credit' }), balance: '6000.00', total: 1 }));
    expect(h).toEqual({ eyebrow: 'Balance', figure: '$6,000.00', side: 'Cr', sub: '1000-002 · Assets · as of Sep 12, 2026. On the Chart of accounts it reads “Less: … ($6,000.00)”: it comes off Assets.', count: '1 entry' });
  });
  it('no entries', () => {
    expect(headOf(reg({ total: 0, balance: '0.00' })).count).toBe('0 entries');
  });
  it('parentsOf goes by the account name at the end, so a name holding › stays whole', () => {
    expect(parentsOf({ path: 'Assets › A › B', name: 'A › B' })).toBe('Assets');
    expect(parentsOf({ path: 'Assets', name: 'Assets' })).toBe('');
  });
});

describe('rows', () => {
  it('registerFigure: contra with its side; overdrawn with a minus', () => {
    expect(registerFigure('6000.00', { contra: true, normalSide: 'credit' })).toBe('$6,000.00 Cr');
    expect(registerFigure('-310.42', { contra: false, normalSide: 'debit' })).toBe('−$310.42');
  });
  it('the year line sits on the newest row of the older year', () => {
    expect(yearLine(row({ postingDate: '2025-12-18', balance: '26740.00', lastOfYear: true }), { contra: false, normalSide: 'debit' })).toEqual({ year: '2025', amount: '$26,740.00', next: '2026' });
    expect(yearLine(row(), { contra: false, normalSide: 'debit' })).toBeNull();
  });
  it('a reversed pair names each other with the date', () => {
    expect(registerLinkLine(row({ status: 'reversed', link: { journalNumber: '43', postingDate: '2026-01-05' } }))).toBe('reversed by JE-000043, Jan 5, 2026');
    expect(registerLinkLine(row({ status: 'reversal', link: { journalNumber: '38', postingDate: '2025-12-18' } }))).toBe('reversal of JE-000038, Dec 18, 2025');
    expect(registerLinkLine(row())).toBeNull();
  });
  it('rowDate shows the year off the as-of year', () => {
    expect(rowDate('2026-01-05', '2026-09-12')).toBe('Jan 5');
    expect(rowDate('2025-12-18', '2026-09-12')).toBe('Dec 18, 2025');
  });
  it('statusOf and postedByText', () => {
    expect(statusOf('reversal').label).toBe('Reversal');
    expect(statusOf('reversed').label).toBe('Reversed');
    expect(postedByText({ kind: 'former' })).toBe('A former member');
    expect(postedByText({ kind: 'member', name: 'Mosko' })).toBe('Mosko');
  });
});

describe('opened entry', () => {
  const leg = (o: Partial<EntryLeg> = {}): EntryLeg => ({ accountId: 'x', number: '7415', path: 'Expenses › Household supplies', side: 'debit', amount: '84.20', memo: null, taxTag: null, class: 'expense', normalSide: 'debit', contra: false, custodial: false, ...o });
  const entry = (o: Partial<LedgerEntry> = {}): LedgerEntry => ({
    entryId: 'e',
    journalNumber: '212',
    postingDate: '2026-09-09',
    description: 'Office Supply Co.',
    postedBy: { kind: 'member', name: 'Mosko' },
    postedAt: '2026-09-09T10:00:00Z',
    status: 'corrected',
    source: 'import',
    amount: '68.50',
    lines: [leg()],
    trail: [],
    reverses: null,
    reversedBy: null,
    canCorrect: true,
    ...o,
  });
  it('a plain entry is one block', () => {
    expect(blocksOf(entry({ status: 'posted', journalNumber: '214', postingDate: '2026-09-12' }), '2026-09-12').map((b) => b.label)).toEqual(['Entry JE-000214 (Sep 12) · Mosko']);
  });
  it('a corrected entry: original struck, reversal, then the corrected entry (the drawing)', () => {
    const t = (role: 'original' | 'reversal', n: string, date: string) => ({ journalNumber: n, role, depth: 1, postingDate: date, postedBy: { kind: 'member' as const, name: 'Mosko' }, postedAt: '', lines: [leg()], replacedBy: [] });
    const b = blocksOf(entry({ trail: [t('reversal', '211', '2026-09-09'), t('original', '209', '2026-09-08')] }), '2026-09-12');
    expect(b.map((x) => [x.label, x.struck])).toEqual([
      ['Original entry JE-000209 (Sep 8) — reversed · Mosko', true],
      ['Reversal JE-000211 (Sep 9) · Mosko', false],
      ['Corrected entry JE-000212 (Sep 9) · Mosko', false],
    ]);
  });
  it('a departed poster reads A former member; a reversal names itself [red if: the nameless "Manager" comes back]', () => {
    expect(blocksOf(entry({ status: 'reversal', postedBy: { kind: 'former' }, journalNumber: '43', postingDate: '2026-01-05' }), '2026-09-12')[0]!.label).toBe('Reversal JE-000043 (Jan 5) · A former member');
  });
  // POLY-242, ruling K9 @ fdeb90acd: each amount sits in its own Debit or Credit column, so neither side carries a sign.
  it('legAmount: no sign on either side; the column says which (POLY-242 K9)  [red if: a credit keeps its minus]', () => {
    expect(legAmount({ side: 'credit', amount: '84.20' })).toBe('$84.20');
    expect(legAmount({ side: 'debit', amount: '84.20' })).toBe('$84.20');
  });
});

// POLY-242, ruling K8 @ fdeb90acd: the journal form, display only. A stable partition: every debit in its entered order, then every credit in its.
describe('debitFirst (POLY-242 K8)', () => {
  const L = (tag: string, side: 'debit' | 'credit') => ({ tag, side });
  it('a mixed entry D1 C1 D2 C2 reads D1 D2 C1 C2  [red if: the lines keep the stored order, or credits come first]', () => {
    expect(debitFirst([L('D1', 'debit'), L('C1', 'credit'), L('D2', 'debit'), L('C2', 'credit')]).map((l) => l.tag)).toEqual(['D1', 'D2', 'C1', 'C2']);
  });
  it('within a side the entered order is kept, never sorted by account or amount  [red if: a side is sorted]', () => {
    const lines = [L('C9', 'credit'), L('D9', 'debit'), L('C1', 'credit'), L('D1', 'debit'), L('C5', 'credit')];
    expect(debitFirst(lines).map((l) => l.tag)).toEqual(['D9', 'D1', 'C9', 'C1', 'C5']);
  });
  it('an all-credit or all-debit block, and an empty one, come back as given', () => {
    expect(debitFirst([L('C2', 'credit'), L('C1', 'credit')]).map((l) => l.tag)).toEqual(['C2', 'C1']);
    expect(debitFirst([L('D2', 'debit'), L('D1', 'debit')]).map((l) => l.tag)).toEqual(['D2', 'D1']);
    expect(debitFirst([])).toEqual([]);
  });
  it('the lines given are not changed: the stored order stays for every other reader  [red if: it sorts in place]', () => {
    const lines = [L('C1', 'credit'), L('D1', 'debit')];
    const out = debitFirst(lines);
    expect(lines.map((l) => l.tag)).toEqual(['C1', 'D1']);
    expect(out).not.toBe(lines);
  });
});
