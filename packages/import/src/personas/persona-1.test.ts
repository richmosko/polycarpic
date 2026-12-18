// POLY-201a thin slice: persona 1 is an adapter registered as `fake-persona-1`; it lists the accounts its profile declares and is deterministic.
import { describe, expect, it, vi } from 'vitest';
import type { Opener, Sealed } from '@poly/secrets';
import { PERSONAS, personaAdapter } from './index.ts';
import { persona1 } from './persona-1.ts';
import { parseInput } from '@poly/parse';
import type { ImportAdapter, Range, RawTxn } from '../../src/adapter.ts';

/** POLY-196: an adapter now fetches bytes; the rows are what the sandbox parses from them. */
const rowsOf = async (a: ImportAdapter, cred: Parameters<ImportAdapter['fetchTransactionInput']>[0], ref: string, r: Range): Promise<RawTxn[]> => {
  const input = await a.fetchTransactionInput(cred, ref, r);
  return parseInput(input.format, input.bytes) as RawTxn[];
};

const SEALED: Sealed = { enc: new Uint8Array(0), ciphertext: new Uint8Array(0), key_id: 'k1', alg_version: 1 };
const opener = { use: vi.fn(async () => { throw new Error('a persona must not open anything'); }) } as unknown as Opener;
const YEAR = { from: '2026-01-01', to: '2026-12-31' };

describe('persona 1: adapter and determinism', () => {
  it('is registered under fake-persona-1 and the adapter carries that id', () => {
    expect(PERSONAS['fake-persona-1']).toBe(persona1);
    expect(personaAdapter(persona1, opener).id).toBe('fake-persona-1');
  });
  it('lists exactly the accounts the profile declares, with four-character masks', async () => {
    const listed = await personaAdapter(persona1, opener).listAccounts(SEALED);
    expect(persona1.accounts.length).toBeGreaterThan(0);
    expect(listed.map((a) => a.ref)).toEqual(persona1.accounts.map((a) => a.ref));
    for (const a of listed) expect(a.numberMask).toMatch(/^.{4}$/);
  });
  it('same profile and range give identical rows, from any instance; a different seed gives different rows', async () => {
    const ref = persona1.accounts[0]!.ref;
    const one = await rowsOf(personaAdapter(persona1, opener), SEALED, ref, YEAR);
    const two = await rowsOf(personaAdapter(persona1, opener), SEALED, ref, YEAR);
    expect(one.length).toBeGreaterThan(0); // control: an empty answer makes the equality vacuous
    expect(two).toEqual(one);
    const other = await rowsOf(personaAdapter({ ...persona1, seed: `${persona1.seed}-x` }, opener), SEALED, ref, YEAR);
    expect(other).not.toEqual(one);
  });
});
