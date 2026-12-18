// POLY-194: the GET's reply is checked by hand (no zod in the browser bundle). Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { parseConnections } from './types';

const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const conn = (over: Record<string, unknown> = {}) => ({
  id: ID, provider: 'fake', providerName: 'Fake source', sourceType: 'aggregator', linkHealth: 'ok', state: 'linked', linkedAt: '2026-12-01T10:00:00Z', unlinkedAt: null,
  linkedByMe: true, canUnlink: true, accounts: [{ id: ID, name: 'Checking', numberMask: '0001', tracked: true, custodialAccountId: null }], canSync: false, syncRequestedAt: null, syncFreeAt: null, canAskAgain: false, lastBatch: null, forReview: 0, ...over,
});
const reply = (over: Record<string, unknown> = {}) => ({ canLink: true, canMap: true, linkOn: true, canSchedule: true, importSchedule: { schedule: '6h', isDefault: true }, providers: [{ id: 'fake', name: 'Fake source', description: 'd', group: 'Test data' }], connections: [conn()], ...over });

describe('parseConnections', () => {
  it('reads the reply and copies nothing it does not draw [red if: an unknown key reaches the page]', () => {
    const v = parseConnections(reply({ connections: [conn({ enc: 'secret', linkedByUserId: 'u' })], extra: 1 }));
    expect(v?.connections[0]).not.toHaveProperty('enc');
    expect(v?.connections[0]).not.toHaveProperty('linkedByUserId');
    expect(v).not.toHaveProperty('extra');
    expect(v?.providers[0]).toEqual({ id: 'fake', name: 'Fake source', description: 'd', group: 'Test data' });
  });
  it('refuses a reply with a wrong type anywhere [red if: a bad state, flag, account or batch is let through]', () => {
    expect(parseConnections(null)).toBeNull();
    expect(parseConnections(reply({ canMap: 'yes' }))).toBeNull();
    expect(parseConnections(reply({ connections: [conn({ state: 'gone' })] }))).toBeNull();
    expect(parseConnections(reply({ connections: [conn({ accounts: [{ id: 'x' }] })] }))).toBeNull();
    expect(parseConnections(reply({ connections: [conn({ lastBatch: { status: 'done' } })] }))).toBeNull();
    expect(parseConnections(reply({ connections: [conn({ id: 'not-a-uuid' })] }))).toBeNull();
  });
  it('takes a provider without description or group, and an empty list [red if: the optional fields are required]', () => {
    expect(parseConnections(reply({ providers: [{ id: 'fake', name: 'Fake source' }], connections: [] }))?.providers).toEqual([{ id: 'fake', name: 'Fake source' }]);
  });
});
