// POLY-191e (ruling §5, §6): the page load. The session and the list read are replaced; the role lookup is real.
// Titles end [red if: <mutation>].
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ENTITY = '11111111-1111-4111-8111-111111111111';
const RAW = '0f8fad5b-d9cb-469f-a165-70867728950e';
const HANDLE = 'h'.repeat(43);
const list = { forReview: [], posted: [], counts: { forReview: 0, posted: 0 }, lastImportAt: null, canPost: true, accounts: [] };
const calls: { reads: unknown[][]; handles: string[] } = { reads: [], handles: [] };
vi.mock('@poly/db', () => ({
  // POLY-238: the load sets the read transaction's planner settings first; nothing to set on a fake transaction.
  entityReadSettings: async () => {},
  withSession: async (h: string, fn: (tx: unknown) => unknown) => {
    calls.handles.push(h);
    return fn({});
  },
}));
vi.mock('@poly/posting', () => ({ reviewList: async (...a: unknown[]) => (calls.reads.push(a), list) }));

const run = async (parent: unknown, query = '', handle: string | null = HANDLE) => {
  const { load } = await import('./+page.server.ts');
  return (load as (e: unknown) => Promise<Record<string, any>>)({
    locals: { handle: handle ?? undefined },
    parent: async () => parent,
    url: new URL(`http://x/transactions${query}`),
  });
};
const as = (role: string) => ({ current: ENTITY, switcher: [{ id: ENTITY, name: 'Family Trust', type: 'trust', role }] });

beforeEach(() => {
  calls.reads = [];
  calls.handles = [];
});

describe('the Transactions load', () => {
  it('reads the current entity once on the caller’s handle and streams it  [red if: the load awaits the list, or reads another entity]', async () => {
    const out = await run(as('manager'));
    expect(out.review).toBeInstanceOf(Promise);
    expect(await out.review).toEqual(list);
    expect(calls.handles).toEqual([HANDLE]);
    expect(calls.reads).toHaveLength(1);
    expect(calls.reads[0]!.slice(1)).toEqual([ENTITY, { posted: undefined }]);
    expect(out).toMatchObject({ entityId: ENTITY, entityName: 'Family Trust', role: 'manager' });
  });
  it('passes ?posted through to the read  [red if: a refused post cannot name who posted it]', async () => {
    await (await run(as('owner'), `?posted=${RAW}`)).review;
    expect(calls.reads[0]![2]).toEqual({ posted: RAW });
  });
  it('reads nothing for a user with no current entity  [red if: the empty case reads or throws]', async () => {
    expect(await run({ current: null, switcher: [] })).toMatchObject({ entityId: null, review: null });
    expect(calls.reads).toHaveLength(0);
  });
  it('answers 401 with no handle  [red if: the load reads without a session]', async () => {
    await expect(run(as('owner'), '', null)).rejects.toMatchObject({ status: 401 });
  });
});
