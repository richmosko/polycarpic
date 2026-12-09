// POLY-194: the Connections page's sentences, word for word from DESIGN 5.19 (styled-screens/connections.html). Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { attention, badgeOf, dayOf, defaultTarget, lastSyncHead, linkErrorOf, metaLine, resultParts, timeOf, trackedLine, unlinkConsequences } from './copy';

const now = new Date(2026, 11, 9, 12, 0);
const at = (m: number, d: number, h = 9, min = 41) => new Date(2026, m, d, h, min).toISOString();

describe('dates', () => {
  it('say today, or the short date [red if: today is spelled as a date]', () => {
    expect(dayOf(at(11, 9), now)).toBe('today');
    expect(dayOf(at(10, 2), now)).toBe('Nov 2');
    expect(timeOf(at(11, 9))).toBe('9:41 AM');
  });
  it('carry the year when it is not this one [red if: last year reads as this year]', () => {
    expect(dayOf(new Date(2025, 10, 2).toISOString(), now)).toBe('Nov 2, 2025');
  });
});

describe('the linker line', () => {
  it('names you, or another member, and when it was unlinked [red if: the linker is guessed from anything but linkedByMe]', () => {
    expect(metaLine({ linkedAt: at(10, 2), unlinkedAt: null, linkedByMe: true }, now)).toBe('Linked Nov 2 by you');
    expect(metaLine({ linkedAt: at(11, 1), unlinkedAt: null, linkedByMe: false }, now)).toBe('Linked Dec 1 by another member');
    expect(metaLine({ linkedAt: at(10, 3), unlinkedAt: at(10, 30), linkedByMe: true }, now)).toBe('Linked Nov 3 by you · unlinked Nov 30');
  });
});

describe('the badge', () => {
  const base = { state: 'linked' as const, linkHealth: 'ok', running: false, lastBatch: null };
  it('follows the state first, then health, then the batch [red if: a stale link reads Connected, or unlinking reads Syncing]', () => {
    expect(badgeOf(base).label).toBe('Connected');
    expect(badgeOf({ ...base, running: true }).label).toBe('Syncing');
    expect(badgeOf({ ...base, linkHealth: 'token_expired' }).label).toBe('Needs attention');
    expect(badgeOf({ ...base, lastBatch: { status: 'failed', startedAt: '', finishedAt: null, inserted: 0, duplicate: 0 } }).label).toBe('Last sync failed');
    expect(badgeOf({ ...base, state: 'unlinking', running: true }).label).toBe('Unlinking');
    expect(badgeOf({ ...base, state: 'unlinked', linkHealth: 'stale' }).label).toBe('Unlinked');
  });
});

describe('the last sync', () => {
  it('counts new, then duplicates skipped, and says none when nothing is new [red if: duplicates hide a zero, or the plural is wrong]', () => {
    expect(resultParts({ inserted: 3, duplicate: 1 })).toEqual({ strong: '3 new', rest: ', 1 duplicate skipped' });
    expect(resultParts({ inserted: 31, duplicate: 2 })).toEqual({ strong: '31 new', rest: ', 2 duplicates skipped' });
    expect(resultParts({ inserted: 5, duplicate: 0 })).toEqual({ strong: '5 new', rest: '' });
    expect(resultParts({ inserted: 0, duplicate: 4 })).toEqual({ strong: null, rest: 'no new transactions' });
  });
  it('heads with the time of the finished batch only [red if: a running or failed batch is shown as a last sync]', () => {
    const b = { status: 'done' as const, startedAt: at(11, 9), finishedAt: at(11, 9), inserted: 0, duplicate: 0 };
    expect(lastSyncHead(b, now)).toBe('Last sync today, 9:41 AM');
    expect(lastSyncHead({ ...b, status: 'failed' }, now)).toBeNull();
    expect(lastSyncHead(null, now)).toBeNull();
  });
});

describe('the other words', () => {
  it('Needs attention says why and what to do, and when the last import was [red if: the date is invented when there is none]', () => {
    expect(attention('Coinbase', at(11, 3), now)).toEqual({
      title: 'Coinbase sign-in expired',
      body: 'Coinbase asks you to sign in again from time to time. Until then nothing new is imported; the last import was Dec 3. To resume, unlink it and connect Coinbase again: what is already imported stays.',
    });
    expect(attention('Coinbase', null, now)!.body).not.toContain('last import');
  });
  it('counts tracked accounts [red if: untracked accounts are counted]', () => {
    expect(trackedLine([{ tracked: true }, { tracked: true }, { tracked: false }])).toBe('2 of 3 tracked');
  });
  it('the unlink confirmation says the three things, with the tracked count [red if: a consequence is dropped or the count is typed]', () => {
    const k = unlinkConsequences(3);
    expect(k.map((x) => x.lead)).toEqual(['Access is revoked at the provider.', 'What was imported stays in the books.', 'Future imports stop.']);
    expect(k[2]!.rest).toContain('Its 3 tracked accounts stay in Custodial Accounts');
    expect(unlinkConsequences(1)[2]!.rest).toContain('Its 1 tracked account stay');
  });
  it('a link answer maps to one drawn error [red if: a 429 or 503 reads as a plain failure]', () => {
    expect(linkErrorOf(429)).toBe('too_many');
    expect(linkErrorOf(503)).toBe('unavailable');
    expect(linkErrorOf(500)).toBe('failed');
    expect(linkErrorOf(0)).toBe('failed');
  });
  it('a mapping defaults to the custodial account with the same last four, else Not tracked [red if: an ambiguous match is picked]', () => {
    const t = [
      { id: 'a', mask: '··1234' },
      { id: 'b', mask: '··5678' },
      { id: 'c', mask: '··5678' },
    ];
    expect(defaultTarget('1234', t)).toBe('a');
    expect(defaultTarget('5678', t)).toBeNull();
    expect(defaultTarget('0000', t)).toBeNull();
    expect(defaultTarget(null, t)).toBeNull();
  });
});
