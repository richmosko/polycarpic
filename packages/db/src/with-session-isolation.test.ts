// POLY-110 R6 (arch-ruling.md): withSession gains one option, { isolation: 'repeatable read' }, as its third argument. It changes only the BEGIN
// text, to `BEGIN ISOLATION LEVEL REPEATABLE READ`; app.enter_session stays the FIRST statement after it (C-86). Without the option BEGIN is
// byte for byte what it was. A stubbed client: no database.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: string[] = [];

vi.mock('./pool.ts', () => {
  const client = {
    query: vi.fn(async (text: string) => {
      sent.push(String(text));
      if (/enter_session/.test(String(text))) return { rows: [{ xid: '12345', user_id: 'u', session_id: 's', name: null, image: null, expires_at: new Date().toISOString() }], command: 'SELECT' };
      if (/pg_current_xact_id_if_assigned/.test(String(text))) return { rows: [{ x: '12345' }], command: 'SELECT' };
      const tag = /^(BEGIN|COMMIT|ROLLBACK)/.exec(String(text))?.[1];
      return { rows: [], command: tag ?? 'OK' };
    }),
    release: vi.fn(),
  };
  const pool = { connect: async () => client };
  return { appPool: () => pool, workerPool: () => pool, operatorPool: () => pool, configure: () => {}, close: async () => {} };
});

import { withSession } from './context.ts';

beforeEach(() => { sent.length = 0; });

describe('withSession isolation option', () => {
  it('with { isolation: "repeatable read" } the first statement is exactly BEGIN ISOLATION LEVEL REPEATABLE READ and enter_session is the second  [red: SET TRANSACTION sent after the first query, or the option ignored]', async () => {
    await (withSession as any)('h'.repeat(43), async () => 'ran', { isolation: 'repeatable read' });
    expect(sent[0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ');
    expect(sent[1]).toBe('SELECT * FROM app.enter_session($1)');
    expect(sent.some((s) => /SET TRANSACTION/i.test(s))).toBe(false);
    expect(sent.at(-1)).toBe('COMMIT');
  });
  it('without the option BEGIN is the plain text it always was', async () => {
    await withSession('h'.repeat(43), async () => 'ran');
    expect(sent[0]).toBe('BEGIN');
    expect(sent[1]).toBe('SELECT * FROM app.enter_session($1)');
  });
});
