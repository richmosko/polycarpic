// POLY-194: the Connections page by role, server-rendered. A control the server would refuse is absent, not disabled; Sync now and the import
// schedule are POLY-204's and appear nowhere. Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/state', () => ({ page: { url: new URL('http://x/custodial-accounts/connections'), data: {} } }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
import Page from './+page.svelte';

const E = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const id = (n: number) => `0f8fad5b-d9cb-469f-a165-7086772895${String(n).padStart(2, '0')}`;
const acct = (n: number, name: string, tracked: boolean) => ({ id: id(n), name, numberMask: '4417', tracked, custodialAccountId: tracked ? id(90) : null });
const conn = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  provider: 'fake-persona-1',
  providerName: 'Persona 1',
  sourceType: 'aggregator',
  linkHealth: 'ok',
  state: 'linked',
  linkedAt: new Date().toISOString(),
  unlinkedAt: null,
  linkedByMe: true,
  canUnlink: true,
  accounts: [acct(1, 'Everyday Checking', true), acct(2, 'Brokerage Cash', false)],
  running: false,
  lastBatch: null,
  forReview: 0,
  ...over,
});
const html = (view: Record<string, unknown>) =>
  render(Page as never, {
    props: { data: { entity: { id: E, name: 'Family Trust' }, targets: [{ id: id(90), name: 'Primary Checking', mask: '··1234' }], secondStep: null, view: { linkOn: true, providers: [{ id: 'fake', name: 'Fake source' }], canMap: view.canLink, ...view } } } as never,
  }).body;

describe('the Connections page', () => {
  it('a manager sees New connection, Change accounts and Unlink on a connection they linked [red if: a control is missing for who may use it]', () => {
    const out = html({ canLink: true, connections: [conn(10)] });
    expect(out).toContain('New connection');
    expect(out).toContain('Change accounts…');
    expect(out).toContain('Unlink…');
  });
  it('a manager sees no Unlink on another member’s connection, and the reason [red if: a control the server refuses is drawn]', () => {
    const out = html({ canLink: true, connections: [conn(10, { linkedByMe: false, canUnlink: false })] });
    expect(out).not.toContain('Unlink…');
    expect(out).toContain('Only the member who linked it, or an owner, can unlink it.');
    expect(out).toContain('Linked today by another member');
  });
  it('a viewer sees the list and no control at all, nothing disabled [red if: a viewer is offered link, unlink or change]', () => {
    const out = html({ canLink: false, connections: [conn(10, { canUnlink: false })] });
    expect(out).toContain('Persona 1');
    for (const word of ['New connection', 'Change accounts', 'Unlink…', 'Only the member who linked it']) expect(out).not.toContain(word);
    expect(out).not.toMatch(/<button/);
  });
  it('the empty state asks a viewer to find an owner or manager, and a manager to connect [red if: the viewer sees a button]', () => {
    const viewer = html({ canLink: false, connections: [] });
    expect(viewer).toContain('No connections yet');
    expect(viewer).toContain('An owner or manager of Family Trust makes connections.');
    expect(viewer).not.toMatch(/<button/);
    expect(html({ canLink: true, connections: [] })).toContain('New connection');
  });
  it('Sync now and the schedule are nowhere [red if: POLY-204’s controls leak into this build]', () => {
    const out = html({ canLink: true, connections: [conn(10, { lastBatch: { status: 'done', startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), inserted: 3, duplicate: 1 }, forReview: 8 })] });
    expect(out).not.toMatch(/Sync now|Import schedule|coming soon/i);
    expect(out).toContain('3 new');
    expect(out).toContain('1 duplicate skipped');
    expect(out).toContain('8 waiting in For review');
  });
  it('an unlinking connection shows no controls and says imports have stopped; an unlinked one lands under Unlinked, read-only [red if: a revoke in flight can be unlinked again, or a tombstone can be edited from the page]', () => {
    const during = html({ canLink: true, connections: [conn(10, { state: 'unlinking' })] });
    expect(during).toContain('Unlinking');
    expect(during).toContain('Imports have stopped.');
    expect(during).not.toContain('Unlink…');
    expect(during).not.toContain('Change accounts');
    const after = html({ canLink: true, connections: [conn(10, { state: 'unlinked', unlinkedAt: new Date().toISOString(), forReview: 31 })] });
    expect(after).toMatch(/>Unlinked</);
    expect(after, 'collapsed on load').toMatch(/<details(?![^>]*\bopen)/);
    expect(after).toContain('31 still waiting in For review');
    expect(after).not.toContain('Change accounts');
    expect(after).not.toContain('Unlink…');
  });
  it('an expired sign-in says why and what to do [red if: Needs attention carries no explanation]', () => {
    const out = html({ canLink: true, connections: [conn(10, { linkHealth: 'token_expired' })] });
    expect(out).toContain('Needs attention');
    expect(out).toContain('Persona 1 sign-in expired');
    expect(out).toContain('Unlink it and connect again');
  });
  it('a server that offers no provider shows that to every role, and no New connection [red if: New connection is drawn with nothing to choose]', () => {
    for (const canLink of [true, false]) {
      const out = html({ canLink, providers: [], connections: [] });
      expect(out).toContain('No provider is set up on this server yet, so no connection can be made.');
      expect(out).not.toContain('New connection');
    }
    expect(html({ canLink: true, providers: [], connections: [conn(10)] })).not.toContain('New connection');
  });
  it('an unlinking or unlinked card counts accounts, draws no caution and no note, keeps a mapped destination [red if: a record reads as something to act on]', () => {
    const open = { ...acct(3, 'High-Yield Savings', true), custodialAccountId: null };
    const accounts = [acct(1, 'Everyday Checking', true), open, acct(2, 'Brokerage Cash', false)];
    for (const state of ['unlinking', 'unlinked']) {
      const out = html({ canLink: true, connections: [conn(10, { state, unlinkedAt: state === 'unlinked' ? new Date().toISOString() : null, accounts })] });
      expect(out, state).toContain('3 accounts');
      expect(out, state).not.toMatch(/\d+ of \d+ tracked/);
      expect(out, state).not.toContain('unmapped-note');
      expect(out, state).not.toContain('No custodial account yet');
      expect(out, state).toContain('No custodial account<');
      expect(out, state).toContain('Primary Checking');
      expect(out, state).toContain('Not tracked');
    }
    expect(html({ canLink: true, connections: [conn(10, { accounts: [open] })] }), 'a live card keeps the caution').toContain('No custodial account yet');
  });
  it('Change accounts follows canMap, not canLink [red if: the control is drawn from the wrong flag]', () => {
    expect(html({ canLink: true, canMap: false, connections: [conn(10)] })).not.toContain('Change accounts');
  });
  it('a mapped account names its custodial account and an untracked one says Not tracked [red if: the destination is dropped]', () => {
    const out = html({ canLink: false, connections: [conn(10, { canUnlink: false })] });
    expect(out).toContain('Primary Checking');
    expect(out).toContain('Not tracked');
    expect(out).toContain('1 of 2 tracked');
    expect(out).not.toContain('No custodial account yet');
  });
  it('a tracked account with no custodial account says so on its row and under the rows, and still counts as tracked [red if: it reads Not tracked or the note is missing]', () => {
    const open = { ...acct(3, 'High-Yield Savings', true), custodialAccountId: null };
    const out = html({ canLink: true, connections: [conn(10, { accounts: [acct(1, 'Everyday Checking', true), open, acct(2, 'Brokerage Cash', false)] })] });
    expect(out).toContain('No custodial account yet');
    expect(out).toContain('2 of 3 tracked');
    expect(out).toContain('1 tracked account has no custodial account yet.');
    expect(out).toContain('Choose one for each with Change accounts…');
    expect(html({ canLink: true, canMap: false, connections: [conn(10, { accounts: [open] })] })).not.toContain('Choose one for each');
  });
});
