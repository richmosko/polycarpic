// POLY-238: entityReadSettings sends one statement, transaction-local, with a caller's own setting first when given. No database.
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { Tx } from './context.ts';
import { entityReadSettings } from './read-settings.ts';

function render(q: any): string {
  if (q && Array.isArray(q.queryChunks)) return q.queryChunks.map(render).join('');
  if (q && q.constructor?.name === 'StringChunk') return (q.value as string[]).join('');
  return '$?';
}
function fakeTx() {
  const texts: string[] = [];
  return { tx: { execute: async (q: unknown) => { texts.push(render(q)); return { rows: [] }; } } as unknown as Tx, texts };
}

describe('entityReadSettings', () => {
  it('one statement: enable_seqscan and jit off, transaction-local, no parameter', async () => {
    const { tx, texts } = fakeTx();
    await entityReadSettings(tx);
    expect(texts).toEqual(["SELECT pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)"]);
  });
  it('a caller\'s own setting goes first in the same statement', async () => {
    const { tx, texts } = fakeTx();
    await entityReadSettings(tx, sql`pg_catalog.set_config('statement_timeout', '3000', true)`);
    expect(texts).toEqual(["SELECT pg_catalog.set_config('statement_timeout', '3000', true), pg_catalog.set_config('enable_seqscan', 'off', true), pg_catalog.set_config('jit', 'off', true)"]);
  });
});
