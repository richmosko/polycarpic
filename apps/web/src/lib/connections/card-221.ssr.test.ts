// POLY-221 C1 (already_linked), C2 and C3 on the connection page, server-rendered, word for word from process/cairn/reviews/POLY-221/design.md. Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import ConnectionCard from './ConnectionCard.svelte';
import MapCard from './MapCard.svelte';
import { allSavedBox, allSavedCount, initCards } from './map-cards';
import type { Batch, Connection } from './types';

const ID = '0f8fad5b-d9cb-469f-a165-708677289510';
const now = new Date(2026, 11, 9, 12, 0);
const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString();
const acct = (n: number, tracked: boolean) => ({ id: `0f8fad5b-d9cb-469f-a165-7086772895${n}0`, name: `Account ${n}`, numberMask: null, tracked, custodialAccountId: tracked ? 't' : null });
const failedBatch: Batch = { status: 'failed', startedAt: at(9, 9, 52), finishedAt: null, inserted: 0, duplicate: 0, failureCode: null, failureRows: null };
const doneBatch: Batch = { status: 'done', startedAt: at(8, 23, 40), finishedAt: at(8, 23, 41), inserted: 3, duplicate: 0 };
const conn = (over: Partial<Connection> = {}): Connection => ({
  id: ID, provider: 'fake-persona-1', providerName: 'Persona 1', sourceType: 'aggregator', linkHealth: 'ok', state: 'linked', linkedAt: at(1, 9, 0), unlinkedAt: null,
  linkedByMe: true, canUnlink: true, accounts: [acct(1, true), acct(2, false)], lastBatch: null, forReview: 0, historyDays: null, canSync: true, syncRequestedAt: null,
  syncFreeAt: null, canAskAgain: false, lastSyncedAt: null, ...over,
});
const noop = () => {};
const html = (c: Connection, o: { canMap?: boolean; off?: boolean } = {}) =>
  render(ConnectionCard, { props: { c, entityId: 'e', entityName: 'Family Trust', canLink: true, canMap: o.canMap ?? true, targets: [{ id: 't', name: 'Primary Checking' }], now, off: o.off ?? false, manager: true, onchange: noop, onunlink: noop } as never }).body;
const text = (s: string) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('C2: a failed card says when its data was last good', () => {
  it('names the last finished sync under the red box, with the For review link  [red if: the line reads lastBatch, or is missing on a failed card]', () => {
    const out = text(html(conn({ lastBatch: failedBatch, lastSyncedAt: at(8, 23, 41), forReview: 2 })));
    expect(out).toContain('The sync at 9:52 AM didn’t finish');
    expect(out).toContain('Last successful sync yesterday, 11:41 PM. 2 waiting in For review');
  });
  it('says no sync has finished when none has  [red if: a never-finished card reads a time, or nothing]', () => {
    expect(text(html(conn({ lastBatch: failedBatch })))).toContain('No sync has finished yet, so nothing has been imported from this connection.');
  });
  it('is not on a healthy card, nor on a Needs attention card  [red if: the line shows beside "Last sync" or a caution box]', () => {
    expect(html(conn({ lastBatch: doneBatch, lastSyncedAt: doneBatch.finishedAt }))).not.toContain('data-testid="last-good"');
    expect(html(conn({ lastBatch: failedBatch, lastSyncedAt: at(8, 23, 41), linkHealth: 'token_expired' }))).not.toContain('data-testid="last-good"');
  });
});

describe('C3: no tracked accounts dims Sync now', () => {
  const none = conn({ accounts: [acct(1, false), acct(2, false)] });
  it('keeps Sync now, aria-disabled and described by the reason, which points at Change accounts…  [red if: the button is removed, or is live]', () => {
    const out = html(none);
    expect(out).toMatch(/aria-disabled="true"[^>]*aria-describedby="sync-untracked-[^"]+"[^>]*data-testid="sync-now"/);
    expect(out).toContain(`id="sync-untracked-${ID}"`);
    expect(text(out)).toContain('Nothing to sync: none of these accounts is tracked (set to import). Choose the ones to import with Change accounts…');
  });
  it('without Change accounts… names who chooses  [red if: a viewer is pointed at a control they lack]', () => {
    expect(text(html(none, { canMap: false }))).toContain('Nothing to sync: none of these accounts is tracked (set to import). An owner or manager of Family Trust chooses the ones to import.');
  });
  it('drops the never-synced line and Off’s Next import, and keeps a past Last sync  [red if: a line promises an import that cannot come]', () => {
    expect(text(html(none))).not.toContain('Not synced yet');
    const past = html(conn({ accounts: none.accounts, lastBatch: doneBatch, lastSyncedAt: doneBatch.finishedAt }), { off: true });
    expect(text(past)).toContain('Last sync yesterday, 11:41 PM');
    expect(past).not.toContain('data-testid="next-import"');
  });
  it('a card with one tracked account, and a card with no accounts, are unchanged  [red if: the check reads "some untracked" or "no accounts"]', () => {
    expect(html(conn())).not.toContain('sync-untracked');
    expect(html(conn({ accounts: [] }))).not.toContain('sync-untracked');
  });
});

describe('C1: a row the first, lost Save had already added and linked (already_linked)', () => {
  const a = { id: 'p1', name: 'Rewards Visa', numberMask: '3096', tracked: true, custodialAccountId: null };
  const card = initCards([a], [], 730, '2026-12-18', 'Persona 1')['p1']!;
  const row = (saved: Record<string, unknown>, arriving: string | null = '2024-12-17') =>
    text(render(MapCard, { props: { a, provider: 'Persona 1', entity: 'Family Trust', targets: [], card, historyDays: 730, today: '2026-12-18', saved: saved as never, arriving } }).body);
  it('reads saved with the stored start, and the note in place of history arriving  [red if: it reads as a refusal, or names the start that was sent]', () => {
    const out = row({ name: 'Rewards Visa', mask: '··3096', added: true, feedStart: '2024-12-17', already: true });
    expect(out).toContain('Added and linked. Feed start Dec 17, 2024.');
    expect(out).toContain('Rewards Visa was already added and linked. An earlier Save went through, so nothing was added twice and nothing changed. Its feed start stays Dec 17, 2024. To change it, use Move feed start… on its card in Custodial Accounts .');
    expect(out).not.toContain('History is still arriving');
    expect(out).not.toContain('was not linked');
  });
  it('a plain saved row has no note  [red if: the note shows on every saved row]', () => {
    expect(row({ name: 'Rewards Visa', mask: '··3096', added: true, feedStart: '2024-12-17' })).not.toContain('already added');
  });
  it('the top box and the footer count  [red if: the box reads as a partial save]', () => {
    expect(allSavedBox(4, 1)).toEqual({ title: 'All 4 saved', body: 'One account was already saved, so it stays as it was; its row says what that means.' });
    expect(allSavedCount(4, 4)).toBe('4 of 4 tracked · all saved');
  });
});
