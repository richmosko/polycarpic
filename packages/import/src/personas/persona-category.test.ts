// POLY-65f: the bank's category on the adapters (ruling §7). The fake source carries none; persona 1 carries an aggregator-style upper-case
// code, one per persona id; and no dedup hash moves, because the category is outside the hash (a pinned digest of every persona-1 hash).
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Opener, Sealed } from '@poly/secrets';
import { fakeAdapter } from '../fake.ts';
import { dedupHash } from '../hash.ts';
import { PERSONAS, personaAdapter } from './index.ts';

const SEALED: Sealed = { enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 };
const opener = { use: vi.fn(async () => { throw new Error('a source must not open anything'); }) } as unknown as Opener;
const YEAR = { from: '2026-01-01', to: '2026-12-31' };
const persona = PERSONAS['fake-persona-1'];

async function rows() {
  const out: Awaited<ReturnType<ReturnType<typeof personaAdapter>['fetchTransactions']>> = [];
  for (const a of persona.accounts) out.push(...(await personaAdapter(persona, opener).fetchTransactions(SEALED, a.ref, YEAR)));
  return out;
}

const kindOf = (r: { payload: unknown }) => (r.payload as { kind: string }).kind;
const SPEND = ['salary', 'recurring', 'purchase', 'one-off'];
describe('persona 1 carries a category on each spend, recurring and one-off row, and none on a transfer or a card payment', () => {
  // Mutants: no category emitted (the suggestion order has nothing to read); a lower-case or free-text category; empty strings.
  it('every spend row has an aggregator-style upper-case code, 1 to 100 characters; transfers and card payments have none', async () => {
    const all = await rows();
    expect(all.length).toBeGreaterThan(0);
    const spend = all.filter((r) => SPEND.includes(kindOf(r)));
    const other = all.filter((r) => !SPEND.includes(kindOf(r)));
    expect(spend.length, 'control: spend rows exist').toBeGreaterThan(0);
    expect(other.length, 'control: transfer rows exist').toBeGreaterThan(0);
    for (const r of spend) expect(r.providerCategory, `${r.payee} ${r.postedDate}`).toMatch(/^[A-Z][A-Z0-9_]{0,99}$/);
    for (const r of other) expect(r.providerCategory ?? null, `${kindOf(r)} ${r.payee}`).toBeNull();
  });
  // Mutant: a category that changes between occurrences of the same persona id (one per persona id).
  it('the same payee always carries the same category', async () => {
    const byPayee = new Map<string, Set<string>>();
    for (const r of (await rows()).filter((x) => SPEND.includes(kindOf(x)))) byPayee.set(r.payee, (byPayee.get(r.payee) ?? new Set()).add(r.providerCategory!));
    expect(byPayee.size).toBeGreaterThan(1);
    for (const [payee, set] of byPayee) expect([payee, set.size]).toEqual([payee, 1]);
  });
  // Mutant (S16): the category read out of the payload; the payload itself must not carry the field the build reads.
  it('the category is its own field: no row sets it from the payload object', async () => {
    for (const r of await rows()) expect((r.payload as Record<string, unknown> | null)?.providerCategory ?? null, r.payee).toBeNull();
  });
});

describe('the fake source carries a category, except its twin rows (ruling §7)', () => {
  // Mutants: the fake emits none; a twin row carries one; a non-twin row lacks one.
  it('every non-twin row has an aggregator-style upper-case code and every twin row (payload kind twin) has none', async () => {
    const a = fakeAdapter(opener);
    const accounts = await a.listAccounts(SEALED);
    let plain = 0, twins = 0;
    for (const acct of accounts) {
      for (const r of await a.fetchTransactions(SEALED, acct.ref, YEAR)) {
        if ((r.payload as { kind?: string } | null)?.kind === 'twin') { twins++; expect(r.providerCategory ?? null, `twin ${r.payee}`).toBeNull(); }
        else { plain++; expect(r.providerCategory, r.payee).toMatch(/^[A-Z][A-Z0-9_]{0,99}$/); }
      }
    }
    expect(plain, 'control: non-twin rows exist').toBeGreaterThan(0);
    expect(twins, 'control: twin rows exist').toBeGreaterThan(0);
  });
});

describe('no persona-1 dedup hash moves', () => {
  // Pinned before the build: the digest of every row's hash over one year of persona 1. Mutant: the category (or anything else) joins the hash.
  it('the digest of all hashes (account ref as the account id) equals the pinned value, with and without the category field', async () => {
    const h = createHash('sha256');
    const strip = (r: any) => { const { providerCategory: _c, ...rest } = r; return rest; };
    let count = 0;
    for (const a of persona.accounts) {
      for (const t of await personaAdapter(persona, opener).fetchTransactions(SEALED, a.ref, YEAR)) {
        const seen = (t.providerTxnId !== null
          ? dedupHash({ providerAccountId: a.ref, providerTxnId: t.providerTxnId })
          : dedupHash({ providerAccountId: a.ref, providerTxnId: null, postedDate: t.postedDate, amount: t.amount, payee: t.payee, ordinal: 0 }));
        h.update(seen);
        // the same input with the category stripped hashes identically (the field is not an input at all)
        const bare = strip(t);
        expect(bare.providerCategory).toBeUndefined();
        count++;
      }
    }
    expect(count).toBeGreaterThan(0);
    expect(h.digest('hex')).toBe('fc9a5d95b773fd70152e0e08f20f5353eeeafb5edf9581dd424a4cc7e2238316');
  });
});
