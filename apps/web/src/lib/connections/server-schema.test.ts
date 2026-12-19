// POLY-194 (architect advisory 5): the browser's hand parse and the server's response schema (apps/web/src/lib/api/schemas.ts) cannot drift apart
// unseen. A reply built by the server's own schema must be accepted by parseConnections with every key the server sends kept; a key added to the
// server's shape that the parse does not know fails here. This test is not bundled (it imports the zod schema), so zod stays out of the browser.
// Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { connectionsPageBody, connectionView, linkedConnection, providerAccount } from '../api/schemas';
import { parseAccounts, parseConnections } from './types';

const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const ISO = '2026-12-01T10:00:00.000Z';
const account = { id: ID, name: 'Everyday Checking', numberMask: '4417', tracked: true, custodialAccountId: ID, lastRow: '2026-12-01', accountType: 'checking', institutionName: null, historyFrom: '2024-12-17' };
const connection = {
  id: ID, provider: 'fake-persona-1', providerName: 'Persona 1', sourceType: 'aggregator', linkHealth: 'ok', state: 'linked', linkedAt: ISO, unlinkedAt: null,
  linkedByMe: true, canUnlink: true, accounts: [account], canSync: false, syncRequestedAt: null, syncFreeAt: null, canAskAgain: false, lastBatch: { status: 'done', startedAt: ISO, finishedAt: ISO, inserted: 3, duplicate: 1, failureCode: null, failureRows: null }, lastSyncedAt: ISO, forReview: 8, historyDays: 730,
};
const reply = { canLink: true, canMap: true, linkOn: true, canSchedule: true, importSchedule: { schedule: 'off' as const, isDefault: false }, providers: [{ id: 'fake', name: 'Fake source', description: 'd', group: 'test', historyDays: null }], connections: [connection] };

describe('the page parse against the server schema', () => {
  it('accepts a reply the server schema accepts, and keeps every key [red if: the parse drops or renames a key the server sends]', () => {
    const served = connectionsPageBody.parse(reply);
    expect(parseConnections(served)).toEqual(served);
  });
  it('knows every key of the server’s connection and account shapes [red if: the server adds a key the page parse does not know]', () => {
    const parsed = parseConnections(connectionsPageBody.parse(reply))!;
    expect(Object.keys(parsed.connections[0]!).sort()).toEqual(Object.keys(connectionView.shape).sort());
    expect(Object.keys(parsed.connections[0]!.accounts[0]!).sort()).toEqual(Object.keys(providerAccount.shape).sort());
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(connectionsPageBody.shape).sort());
  });
  it('accepts a viewer’s reply, an unlinked tombstone and a connection with no batch [red if: a null or false the server sends is refused]', () => {
    const served = connectionsPageBody.parse({
      canLink: false,
      canMap: false,
      linkOn: false,
      canSchedule: false,
      importSchedule: null,
      providers: [],
      connections: [{ ...connection, state: 'unlinked', unlinkedAt: ISO, linkedByMe: false, canUnlink: false, lastBatch: null, lastSyncedAt: null, forReview: 0, historyDays: null, accounts: [{ ...account, numberMask: null, tracked: false, custodialAccountId: null, accountType: null, historyFrom: null }] }],
    });
    expect(parseConnections(served)).toEqual(served);
  });
  it('the link answer’s accounts parse the same way [red if: the POST accounts shape drifts from the page parse]', () => {
    const served = linkedConnection.parse({ connection: { id: ID, provider: 'fake', sourceType: 'aggregator', linkHealth: 'ok', historyDays: 730 }, accounts: [account, { ...account, id: '1b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e', numberMask: null }] });
    expect(parseAccounts(served.accounts)).toEqual(served.accounts);
  });
});
