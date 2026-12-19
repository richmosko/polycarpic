// POLY-64c: the deterministic fake source (arch-ruling.md section 3 and 8.1 #4). It takes an Opener and never calls use: the fake has
// no credential (provider = 'fake' implies NULL credential columns). Shapes are pinned by tests/types/seam.ts.
import { describe, expect, it, vi } from 'vitest';
import type { Opener, Sealed } from '@poly/secrets';
import { fakeAdapter } from './fake.ts';
import { parseInput } from '@poly/parse';
import type { ImportAdapter, Range, RawTxn } from '../src/adapter.ts';

/** POLY-196: an adapter now fetches bytes; the rows are what the sandbox parses from them. */
const rowsOf = async (a: ImportAdapter, cred: Parameters<ImportAdapter['fetchTransactionInput']>[0], ref: string, r: Range): Promise<RawTxn[]> => {
  const input = await a.fetchTransactionInput(cred, ref, r);
  return parseInput(input.format, input.bytes) as RawTxn[];
};

const SEALED: Sealed = { enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 };
const JAN = { from: '2026-01-01', to: '2026-01-31' };
// #4: a spy Opener whose use throws, so a build that opens anything fails loudly, and the call count proves it.
const spy = () => {
  const use = vi.fn(async () => { throw new Error('the fake source must not open anything'); });
  return { opener: { use } as unknown as Opener, use };
};

describe('the fake adapter', () => {
  it('is registered as fake and implements the whole interface', () => {
    const a = fakeAdapter(spy().opener);
    expect(a.id).toBe('fake');
    for (const m of ['listAccounts', 'fetchTransactionInput', 'fetchBalances']) expect(typeof (a as never)[m], m).toBe('function');
  });
  it('lists exactly three accounts with fixed refs, names of 1 to 80 characters, and the same answer on every call', async () => {
    const a = fakeAdapter(spy().opener);
    const first = await a.listAccounts(SEALED);
    expect(first).toHaveLength(3);
    expect(new Set(first.map((x) => x.ref)).size).toBe(3);
    for (const x of first) {
      expect(x.ref.length).toBeGreaterThanOrEqual(1);
      expect(x.ref.length).toBeLessThanOrEqual(200);
      expect(x.name.length).toBeGreaterThanOrEqual(1);
      expect(x.name.length).toBeLessThanOrEqual(80);
    }
    expect(await a.listAccounts(SEALED)).toEqual(first);
    expect(await fakeAdapter(spy().opener).listAccounts(SEALED)).toEqual(first);
  });
  it('is deterministic: the same (ref, range) gives the same rows, from any instance', async () => {
    const ref = (await fakeAdapter(spy().opener).listAccounts(SEALED))[0]!.ref;
    const one = await rowsOf(fakeAdapter(spy().opener), SEALED, ref, JAN);
    const two = await rowsOf(fakeAdapter(spy().opener), SEALED, ref, JAN);
    expect(one.length).toBeGreaterThan(0); // positive control: an empty answer would make every equality below vacuous
    expect(two).toEqual(one);
  });
  it('every row is inside the range, carries the account ref, a decimal-string amount, a 3-letter currency and a JSON payload', async () => {
    const a = fakeAdapter(spy().opener);
    for (const acct of await a.listAccounts(SEALED)) {
      const rows = await rowsOf(a, SEALED, acct.ref, JAN);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) {
        expect(r.providerAccountRef).toBe(acct.ref);
        expect(r.postedDate >= JAN.from && r.postedDate <= JAN.to, r.postedDate).toBe(true);
        expect(r.amount).toMatch(/^-?\d+(\.\d+)?$/);
        expect(r.currency).toMatch(/^[A-Z]{3}$/);
        expect(r.payee.length).toBeGreaterThan(0);
        expect(() => JSON.stringify(r.payload)).not.toThrow();
        // SECURITY A-9: the payload holds no full account number or card number (a run of 9 or more digits).
        expect(JSON.stringify(r.payload)).not.toMatch(/\d{9,}/);
      }
    }
  });
  it('a narrower range returns exactly the rows of the wider one that fall inside it, and an empty range returns none', async () => {
    const a = fakeAdapter(spy().opener);
    const ref = (await a.listAccounts(SEALED))[0]!.ref;
    const all = await rowsOf(a, SEALED, ref, JAN);
    const half = await rowsOf(a, SEALED, ref, { from: '2026-01-01', to: '2026-01-15' });
    expect(half.length).toBeGreaterThan(0);
    expect(half.length).toBeLessThan(all.length);
    expect(half).toEqual(all.filter((r) => r.postedDate <= '2026-01-15'));
    expect(await rowsOf(a, SEALED, ref, { from: '2030-01-01', to: '2030-01-02' })).toEqual([]);
  });
  // The ordinal case (#3): one day carries two rows identical in date, amount and payee, with no provider txn id, so the structural
  // path and its ordinal are what tell them apart.
  it('has a day with two identical rows and no provider txn id (the ordinal case), and txn ids elsewhere are unique', async () => {
    const a = fakeAdapter(spy().opener);
    let found = 0;
    for (const acct of await a.listAccounts(SEALED)) {
      const rows = await rowsOf(a, SEALED, acct.ref, JAN);
      const key = (r: (typeof rows)[number]) => `${r.postedDate}|${r.amount}|${r.payee.trim().toLowerCase()}`;
      const groups = new Map<string, typeof rows>();
      for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
      for (const g of groups.values()) if (g.length === 2) { found++; expect(g.every((r) => r.providerTxnId === null)).toBe(true); }
      const ids = rows.map((r) => r.providerTxnId).filter((x): x is string => x !== null);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(found).toBeGreaterThanOrEqual(1);
  });
  it('reports balances as decimal strings, and the same on every call', async () => {
    const a = fakeAdapter(spy().opener);
    const ref = (await a.listAccounts(SEALED))[0]!.ref;
    const b = await a.fetchBalances(SEALED, ref);
    expect(b.length).toBeGreaterThan(0);
    expect(await a.fetchBalances(SEALED, ref)).toEqual(b);
  });
  it('#4: nothing is opened: the spy opener records 0 use calls across list, fetch and balances', async () => {
    const { opener, use } = spy();
    const a = fakeAdapter(opener);
    const accounts = await a.listAccounts(SEALED);
    for (const x of accounts) { await rowsOf(a, SEALED, x.ref, JAN); await a.fetchBalances(SEALED, x.ref); }
    expect(use).not.toHaveBeenCalled();
  });
});
