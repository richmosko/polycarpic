// POLY-108e (ruling §5): the page load. The ledger and the session are replaced; the cookie read, the role test and the strict shapes are real.
// Titles end [red if: <mutation>].
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ENTITY = '11111111-1111-4111-8111-111111111111';
const item = {
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  name: 'Bank Y checking',
  institution: 'Bank Y',
  accountType: 'checking' as const,
  numberLast4: '1234',
  createdAt: '2026-12-01T00:00:00Z',
  book: '17634.7500',
  cash: '17634.7500',
  market: '17634.7500',
  unrealized: '0.0000',
};
const calls: { summary: unknown[][]; handles: string[]; second: string[] } = { summary: [], handles: [], second: [] };
let rolled: unknown;
vi.mock('@poly/db', async (orig) => ({
  ...((await orig()) as object), // @poly/ledger builds sql fragments at import (POLY-211), so the real `sql` must stay
  withEntityRead: async (h: string, fn: (tx: unknown) => unknown) => {
    calls.handles.push(h);
    return fn({});
  },
}));
// POLY-220: a manager's load also reads the second-step state (the move and the map ask for a fresh step-up); a viewer's does not.
vi.mock('@poly/auth/web', async (orig) => ({
  ...((await orig()) as object),
  mySecondStep: async (h: string) => (calls.second.push(h), { secondStep: { secondStepAt: null, step: 'password', hasPassword: true, resetCodeNeeded: false, totpAddedAt: null, passkeys: [] }, recentAuthOk: false }),
}));
vi.mock('@poly/ledger', async (orig) => ({
  ...((await orig()) as object),
  custodialSummary: async (...a: unknown[]) => (calls.summary.push(a), [item]),
  linkedInfo: async () => [],
  entryAccounts: async () => [],
  // rollUp([]) runs at import (EMPTY_VIEW), before any case sets `rolled`: it answers the empty roll-up then.
  rollUp: (items: unknown[]) => (items.length === 0 ? { byInstitution: [], byType: [], totals: { count: 0, market: '0.0000', book: '0.0000', cash: '0.0000', unrealized: '0.0000', owed: null, net: null, netOf: 'market' } } : rolled),
}));

const group = { key: 'bank y', label: 'Bank Y', count: 1, market: '17634.7500', book: '17634.7500', cash: '17634.7500', accounts: [item] };
const totals = { count: 1, market: '17634.7500', book: '17634.7500', cash: '17634.7500', unrealized: '0.0000', owed: null, net: null, netOf: 'market' as const };
const run = async (parent: unknown, cookie?: string, handle: string | null = 'h'.repeat(43)) => {
  const { load } = await import('./+page.server.ts');
  return (load as (e: unknown) => Promise<Record<string, any>>)({
    locals: { handle: handle ?? undefined },
    parent: async () => parent,
    cookies: { get: (n: string) => (n === 'custodial:group' ? cookie : undefined) },
  });
};
const as = (role: string) => ({ current: ENTITY, switcher: [{ id: ENTITY, name: 'Mosko', type: 'person', role }] });

beforeEach(() => {
  calls.summary = [];
  calls.handles = [];
  calls.second = [];
  rolled = { byInstitution: [group], byType: [{ ...group, key: 'checking', label: 'checking' }], totals };
});

describe('the Custodial Accounts load', () => {
  it('reads the summary of the current entity as of today (UTC), once, on the caller\'s handle  [red if: another entity, a stale date or a second read]', async () => {
    const out = await run(as('owner'));
    expect(calls.summary).toHaveLength(1);
    expect(calls.summary[0]![1]).toBe(ENTITY);
    expect(calls.summary[0]![2]).toBe(new Date().toISOString().slice(0, 10));
    expect(calls.handles).toEqual(['h'.repeat(43)]);
    expect(out.entityId).toBe(ENTITY);
    expect(out.pricesAvailable).toBe(false);
  });
  it('sets canManage for owner and manager only  [red if: a viewer can manage]', async () => {
    expect((await run(as('owner'))).canManage).toBe(true);
    expect((await run(as('manager'))).canManage).toBe(true);
    expect(calls.second, 'a manager and an owner read the second-step state').toHaveLength(2);
    expect((await run(as('viewer'))).canManage).toBe(false);
    expect(calls.second, 'a viewer does not').toHaveLength(2);
  });
  it('takes the group-by from the cookie and answers institution for any other value  [red if: x is passed through]', async () => {
    expect((await run(as('owner'), 'type')).groupBy).toBe('type');
    expect((await run(as('owner'), 'institution')).groupBy).toBe('institution');
    for (const c of [undefined, 'x', 'TYPE', '']) expect((await run(as('owner'), c)).groupBy, String(c)).toBe('institution');
  });
  it('returns every account as exactly the nine API keys, in both groupings  [red if: createdAt or another field reaches the page]', async () => {
    const out = await run(as('viewer'));
    const keys = ['accountType', 'book', 'cash', 'id', 'institution', 'market', 'name', 'numberLast4', 'unrealized'];
    for (const g of [...out.byInstitution, ...out.byType]) for (const a of g.accounts) expect(Object.keys(a).sort()).toEqual(keys);
    expect(JSON.stringify(out)).not.toContain('createdAt');
    expect(out.byInstitution[0].accounts[0].numberLast4).toBe('1234');
  });
  it('refuses a row whose mask is longer than four  [red if: a full number can pass through the load]', async () => {
    rolled = { byInstitution: [{ ...group, accounts: [{ ...item, numberLast4: '12345678901234' }] }], byType: [], totals };
    await expect(run(as('owner'))).rejects.toThrow();
  });
  it('draws the empty state for an entity with none, and reads nothing for a user with no entity  [red if: the empty case reads or throws]', async () => {
    rolled = { byInstitution: [], byType: [], totals: { ...totals, count: 0, market: '0.0000', book: '0.0000', cash: '0.0000', unrealized: '0.0000' } };
    expect((await run(as('viewer'))).totals.count).toBe(0);
    calls.summary = [];
    const none = await run({ current: null, switcher: [] });
    expect(calls.summary).toHaveLength(0);
    expect(none).toMatchObject({ entityId: null, canManage: false, byInstitution: [], byType: [] });
    expect(none.totals.count).toBe(0);
  });
  it('answers 401 with no handle  [red if: the load reads without a session]', async () => {
    await expect(run(as('owner'), undefined, null)).rejects.toMatchObject({ status: 401 });
  });
});
