// POLY-64c, K9: withSystem takes the job grant as a 32-byte Uint8Array, refuses anything else before any query, and sends it as the
// fourth bind of the one exact statement. A stubbed client: no database. Texts from security-conditions.md "Exact texts".
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { text: string; values?: unknown[] }[] = [];

vi.mock('./pool.ts', () => {
  const client = {
    query: vi.fn(async (text: string, values?: unknown[]) => {
      sent.push({ text: String(text), values });
      if (/enter_job/.test(String(text))) return { rows: [{ enter_job: '12345' }], command: 'SELECT' };
      if (/pg_current_xact_id_if_assigned/.test(String(text))) return { rows: [{ x: '12345' }], command: 'SELECT' };
      // node-pg reports the statement's own command tag; context.ts treats a COMMIT that does not answer 'COMMIT' as an aborted transaction.
      const tag = /^(BEGIN|COMMIT|ROLLBACK)/.exec(String(text))?.[1];
      return { rows: [], command: tag ?? 'OK' };
    }),
    release: vi.fn(),
  };
  const pool = { connect: async () => client };
  return { appPool: () => pool, workerPool: () => pool, operatorPool: () => pool, configure: () => {}, close: async () => {} };
});

import { withSystem } from './context.ts';

const E = '00000000-0000-4000-8000-000000000003';
const C = '00000000-0000-4000-8000-000000000004';
const TEXT = 'withSystem: a job grant is required';
const run = (grant: unknown) => withSystem('import_poll', { entityId: E, connectionId: C }, grant as Uint8Array, async () => 'ran').then(() => null, (e: unknown) => e as Error);

beforeEach(() => { sent.length = 0; });

describe('K9: the grant argument of withSystem', () => {
  it('positive: a 32-byte Uint8Array runs the callback and is the fourth bind of the entering statement', async () => {
    const grant = new Uint8Array(32).fill(9);
    expect(await run(grant)).toBeNull();
    const enter = sent.find((s) => /enter_job/.test(s.text));
    expect(enter?.text).toMatch(/^SELECT app\.enter_job\(\$1, \$2, \$3, \$4\)$/);
    expect(enter?.values?.slice(0, 3)).toEqual(['import_poll', E, C]);
    expect(Buffer.from(enter?.values?.[3] as Uint8Array).equals(Buffer.alloc(32, 9))).toBe(true);
  });
  // Each refusal is a TypeError with the ruled text, and no query ran: not even BEGIN.
  for (const [name, grant] of [
    ['undefined', undefined], ['null', null], ['a string', 'a'.repeat(32)], ['a 31-byte array', new Uint8Array(31)], ['a 33-byte array', new Uint8Array(33)],
    ['a plain array of 32 numbers', Array.from({ length: 32 }, () => 1)], ['a Buffer-like object', { length: 32 }],
  ] as const) {
    it(`${name} is refused with TypeError "${TEXT}" before any query  [red if: the check is missing, late, or accepts a string (R-43)]`, async () => {
      const x = await run(grant);
      expect(x).toBeInstanceOf(TypeError);
      expect(x?.message).toBe(TEXT);
      expect(sent).toEqual([]);
    });
  }
  it('the grant never appears in an error message or in a logged line', async () => {
    const grant = new Uint8Array(32).fill(0xab);
    const x = await run(new Uint8Array(33).fill(0xab));
    expect(JSON.stringify([x?.message, x?.stack])).not.toContain('abab');
    expect(await run(grant)).toBeNull();
  });
});
