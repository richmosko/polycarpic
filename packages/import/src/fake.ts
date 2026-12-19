// The deterministic `fake` source (ARCH §2.3). Three fixed accounts; rows come from (ref, date) alone, so a re-run returns the same rows.
// One day a month has two identical rows (the ordinal case). It stores no credential: it is handed an Opener and never calls `use`.
import { createHash } from 'node:crypto';
import { encodeFakeRows } from '@poly/parse';
import type { Opener, Sealed } from '@poly/secrets';
import type { FetchedInput, ImportAdapter, ProviderAccountInfo, Range, RawTxn, ReportedBalance } from './adapter.ts';

export const FAKE_ACCOUNTS: readonly ProviderAccountInfo[] = [
  { ref: 'fake-chk-001', name: 'Fake Checking', numberMask: '0001' },
  { ref: 'fake-sav-002', name: 'Fake Savings', numberMask: '0002' },
  { ref: 'fake-crd-003', name: 'Fake Card', numberMask: '0003' },
];
const PAYEES = ['Corner Cafe', 'Grocer Mart', 'City Transit', 'Hardware Hub', 'Streaming Co', 'Fuel Stop', 'Book Nook'];

/** The bank category the fake reports for each payee, aggregator-style codes. The twin rows below carry none. */
const CATEGORY_OF: Readonly<Record<string, string>> = {
  'Corner Cafe': 'FOOD_AND_DRINK_COFFEE',
  'Grocer Mart': 'FOOD_AND_DRINK_GROCERIES',
  'City Transit': 'TRANSPORTATION_PUBLIC_TRANSIT',
  'Hardware Hub': 'HOME_IMPROVEMENT_HARDWARE',
  'Streaming Co': 'ENTERTAINMENT_TV_AND_MOVIES',
  'Fuel Stop': 'TRANSPORTATION_GAS',
  'Book Nook': 'GENERAL_MERCHANDISE_BOOKSTORES_AND_NEWSSTANDS',
};

const dayRange = (range: Range): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(`${range.from}T00:00:00Z`); t <= Date.parse(`${range.to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const cents = (n: number): string => `${n < 0 ? '-' : ''}${Math.trunc(Math.abs(n) / 100)}.${String(Math.abs(n) % 100).padStart(2, '0')}`;

// The fake's history: 2020 through 2029. A range outside it is empty.
function rowsFor(ref: string, date: string): RawTxn[] {
  if (date < '2020-01-01' || date >= '2030-01-01') return [];
  const d = createHash('sha256').update(`${ref}|${date}`).digest();
  const payee = PAYEES[d[0]! % PAYEES.length]!;
  const base = { providerAccountRef: ref, postedDate: date, currency: 'USD', memo: '' };
  const out: RawTxn[] = [];
  // The savings account carries provider ids, so both hash paths run; the others hash structurally.
  const withId = ref === 'fake-sav-002';
  if (d[1]! % 3 !== 0) {
    const amount = cents(-(100 + ((d[2]! * 256 + d[3]!) % 20000)));
    out.push({ ...base, amount, payee, providerTxnId: withId ? `fk-${d.subarray(0, 6).toString('hex')}` : null, providerCategory: CATEGORY_OF[payee]!, payload: { source: 'fake', ref, date, kind: 'purchase' } });
  }
  if (date.endsWith('-15') && !withId) {
    // Two identical rows on one day: the structural path tells them apart by ordinal.
    for (let i = 0; i < 2; i++) {
      out.push({ ...base, amount: '-4.50', payee: 'Coffee Shop', providerTxnId: null, payload: { source: 'fake', ref, date, kind: 'twin' } });
    }
  }
  return out;
}

/** The fake's rows for one account over a range: what its `fake-rows/1` bytes carry. */
export const fakeRows = (ref: string, range: Range): RawTxn[] => dayRange(range).flatMap((day) => rowsFor(ref, day));

export function fakeAdapter(_opener: Opener): ImportAdapter {
  return {
    id: 'fake',
    capabilities: ['transactions', 'balances'],
    connect: async () => null,
    listAccounts: async () => FAKE_ACCOUNTS.map((a) => ({ ...a })),
    // POLY-196: the rows cross to the sandbox as `fake-rows/1` bytes, as a real provider's response will.
    fetchTransactionInput: async (_cred: Sealed | null, accountRef: string, range: Range): Promise<FetchedInput> => ({ format: 'fake-rows/1', bytes: encodeFakeRows(fakeRows(accountRef, range)) }),
    fetchBalances: async (_cred: Sealed | null, accountRef: string): Promise<ReportedBalance[]> => {
      const d = createHash('sha256').update(`bal|${accountRef}`).digest();
      return [{ providerAccountRef: accountRef, asOf: '2026-01-01', amount: cents(100_000 + d[0]! * 100), currency: 'USD' }];
    },
    revoke: async () => {},
  };
}
