// POLY-219 ruling §4: the route's import_check answer. A commit-time import check refusing the replacement is reachable only by a race
// (unmeasured), so this test throws a database error carrying a gated message from a replaced withSession and reads the route's answer.
// The session is replaced; the schema, the gate table (journalRefusalGate) and the route are real. Titles end [red if: <wrong build>].
import { beforeEach, describe, expect, it, vi } from 'vitest';

let thrown: unknown = null;
vi.mock('@poly/db', async (orig) => ({
  ...((await orig()) as object),
  withSession: async () => { throw thrown; },
}));

const ENTITY = '11111111-1111-4111-8111-111111111111';
const ENTRY = '22222222-2222-4222-8222-222222222222';
const pgError = (code: string, message: string) => Object.assign(new Error(message), { code });
const call = async (body: unknown) => {
  const { POST } = await import('./+server.ts');
  const request = new Request(`https://app.qa.test/api/v1/entities/${ENTITY}/journal-entries/${ENTRY}/correct`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const res = await (POST as (e: unknown) => Promise<Response>)({ locals: { handle: 'h'.repeat(43), session: { user: { id: `u-${Math.random()}` } } }, params: { id: ENTITY, entryId: ENTRY }, request });
  return { status: res.status, body: await res.json() };
};
const importBody = { kind: 'import', description: 'Dinner', lines: [{ accountId: '33333333-3333-4333-8333-333333333333', side: 'debit', amount: '84.12', memo: null }] };
const entryBody = { kind: 'entry', postingDate: '2026-01-15', description: 'Dinner', lines: [{ accountId: '33333333-3333-4333-8333-333333333333', side: 'debit', amount: '1.00', memo: null }, { accountId: '44444444-4444-4444-8444-444444444444', side: 'credit', amount: '1.00', memo: null }] };

beforeEach(() => { thrown = null; });

describe('import_check: a commit-time import check refusing R (a race only; the mapping tested with a thrown gated error)', () => {
  it.each([
    ['G5', `journal entry ${ENTRY} custodial leg does not match its raw transactions`],
    ['G3', `journal entry ${ENTRY} date differs from its raw transactions`],
    ['G4', `journal entry ${ENTRY} is linked to no draft`],
    ['G1', `journal entry ${ENTRY} is not balanced`],
  ])('a %s refusal on kind import answers 409 {code:"import_check"} and nothing of the database text  [red if: the gate unmapped, or the message leaked]', async (_gate, message) => {
    thrown = pgError('23514', message);
    const a = await call(importBody);
    expect(a).toEqual({ status: 409, body: { code: 'import_check' } });
  });
  it('the same gated error on kind entry is not import_check  [red if: the mapping applied to every kind]', async () => {
    thrown = pgError('23514', `journal entry ${ENTRY} custodial leg does not match its raw transactions`);
    const a = await call(entryBody).catch(() => ({ status: 500, body: { code: 'thrown' } }));
    expect(a.body.code).not.toBe('import_check');
  });
  it('an ungated error on kind import is not import_check  [red if: every error read as import_check]', async () => {
    thrown = pgError('XX000', 'something else');
    const a = await call(importBody).catch(() => ({ status: 500, body: { code: 'thrown' } }));
    expect(a.body.code).not.toBe('import_check');
  });
});
