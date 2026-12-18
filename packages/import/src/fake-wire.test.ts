// POLY-196 (ruling.md @ 954a64fd §1 C2, §5 adapter.ts): the fake and persona adapters hand the parser bytes in `fake-rows/1`, and the rows
// that come back through parseInput and validateRows are the rows main's adapters returned. The digests below were taken from main's
// fetchTransactions at e20e5f33d (qa-196, 2026-12-18) over 2026-01-01..31: sha256 over the sorted JSON tuples
// [ref, postedDate, amount, currency, payee, memo, providerTxnId, providerCategory ?? null, payload], joined by "\n".
// Titles end [red if: <wrong build>]. Red today: fetchTransactionInput, parseInput and validateRows do not exist.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Opener } from '@poly/secrets';
import { PARSER_INPUT_MAX_BYTES, parseInput } from '@poly/parse';
import { fakeAdapter, FAKE_ACCOUNTS } from './fake.ts';
import { PERSONAS, personaAdapter } from './personas/index.ts';
import { persona1 } from './personas/persona-1.ts';
import { validateRows } from './writer.ts';

const RANGE = { from: '2026-01-01', to: '2026-01-31' };
const NEVER: Opener = { use: async () => { throw new Error('the fakes open nothing'); } } as unknown as Opener;
const MAIN = {
  fake: { n: 60, sha: '0f8bba38bcdaafd0e18cbe9b861a0c63d95d9ab5701b8346f1c50e0cd79634e9' },
  persona1: { n: 50, sha: '06a89f5b05dd62ddffd0a90c67e8e7bdc4b1d246abcd986b2e9a2c202c012962' },
};

async function through(adapter: any, refs: string[], range = RANGE) {
  const tuples: string[] = [];
  let maxBytes = 0;
  for (const ref of refs) {
    const input = await adapter.fetchTransactionInput(null, ref, range);
    expect(input.format).toBe('fake-rows/1');
    expect(input.bytes).toBeInstanceOf(Uint8Array);
    maxBytes = Math.max(maxBytes, input.bytes.length);
    const parsed = parseInput(input.format, input.bytes);
    const checked = validateRows(parsed, { accountRef: ref, range });
    if (!checked.ok) throw new Error(`the fake's own rows were refused: ${checked.code} ${JSON.stringify(checked.first)}`);
    for (const t of checked.rows as any[]) tuples.push(JSON.stringify([t.providerAccountRef, t.postedDate, t.amount, t.currency, t.payee, t.memo, t.providerTxnId, t.providerCategory ?? null, t.payload]));
  }
  tuples.sort();
  return { n: tuples.length, sha: createHash('sha256').update(tuples.join('\n')).digest('hex'), maxBytes };
}

describe('the fakes cross as bytes and come back unchanged', () => {
  it('fake: the same 60 rows as main, twins included [red if: the wire format or the writer changes a row, or drops a twin]', async () => {
    const r = await through(fakeAdapter(NEVER), FAKE_ACCOUNTS.map((a) => a.ref));
    expect({ n: r.n, sha: r.sha }).toEqual(MAIN.fake);
  });
  it('fake-persona-1: the same 50 rows as main [red if: a persona row changes on the way through]', async () => {
    const r = await through(personaAdapter(persona1, NEVER), persona1.accounts.map((a: { ref: string }) => a.ref));
    expect({ n: r.n, sha: r.sha }).toEqual(MAIN.persona1);
  });
  it('every persona\'s two-year input is under PARSER_INPUT_MAX_BYTES with room (largest measured 421,153 B) [red if: a persona outgrows the cap]', async () => {
    const two = { from: '2024-12-18', to: '2026-12-18' };
    for (const [id, profile] of Object.entries(PERSONAS)) {
      const r = await through(personaAdapter(profile as never, NEVER), (profile as { accounts: { ref: string }[] }).accounts.map((a) => a.ref), two);
      expect(r.maxBytes, id).toBeLessThan(PARSER_INPUT_MAX_BYTES / 4);
    }
  });
  it('the adapter no longer returns rows: fetchTransactions is gone [red if: a path that skips the parser remains]', () => {
    expect((fakeAdapter(NEVER) as unknown as Record<string, unknown>).fetchTransactions).toBeUndefined();
    expect((personaAdapter(persona1, NEVER) as unknown as Record<string, unknown>).fetchTransactions).toBeUndefined();
  });
});
