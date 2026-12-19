// POLY-194: the Connections page's sentences, word for word from DESIGN 5.19 (styled-screens/connections.html). Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unlinkingLine, unlinkingOffLine, unlinkingSlowLine, attention, badgeOf, dayOf, lastSyncHead, linkErrorOf, metaLine, resultParts, timeOf, trackedLine, unlinkConsequences, unlinkedBanner, unlinkError } from './copy';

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
  it('POLY-221 C4: the local day before is "yesterday", late at night or across the year, and two days back is a date [red if: yesterday reads as a date, or the day before yesterday reads yesterday]', () => {
    expect(dayOf(at(11, 8, 23, 41), now)).toBe('yesterday');
    expect(dayOf(at(11, 8, 0, 5), now)).toBe('yesterday');
    expect(dayOf(at(11, 7, 23, 59), now)).toBe('Dec 7');
    expect(dayOf(new Date(2025, 11, 31, 22, 0).toISOString(), new Date(2026, 0, 1, 0, 30))).toBe('yesterday');
    expect(lastSyncHead({ status: 'done', startedAt: at(11, 8, 23, 40), finishedAt: at(11, 8, 23, 41), inserted: 3, duplicate: 0 }, now)).toBe('Last sync yesterday, 11:41 PM');
  });
});

// POLY-221 C4 (design.md C4): the viewer's local calendar day. Same local day "today", the local day before "yesterday", earlier this
// year "Dec 16", another year "Dec 16, 2025". Calendar days, never "24 hours ago" (a DST day has 23 or 25 hours).
describe('C4 the relative day, by the viewer\'s calendar', () => {
  it('the local day before is "yesterday", at either end of it [red if: dayOf has no yesterday]', () => {
    expect(dayOf(at(11, 8, 23, 41), now)).toBe('yesterday');
    expect(dayOf(at(11, 8, 0, 1), now)).toBe('yesterday');
  });
  it('a time 2 hours back across local midnight is "yesterday", not a date [red if: the 2-hour-old batch reads "Dec 8"]', () => {
    expect(dayOf(new Date(2026, 11, 8, 22, 30).toISOString(), new Date(2026, 11, 9, 0, 30))).toBe('yesterday');
  });
  it('two days back is the date; today stays today [red if: yesterday spans more than one calendar day]', () => {
    expect(dayOf(at(11, 7, 23, 59), now)).toBe('Dec 7');
    expect(dayOf(at(11, 9, 0, 0), now)).toBe('today');
  });
  it('the day before New Year\'s Day is "yesterday", not "Dec 31, 2026"; the day before that carries its year [red if: the year test runs first]', () => {
    const ny = new Date(2027, 0, 1, 0, 30);
    expect(dayOf(new Date(2026, 11, 31, 23, 0).toISOString(), ny)).toBe('yesterday');
    expect(dayOf(new Date(2026, 11, 30, 23, 0).toISOString(), ny)).toBe('Dec 30, 2026');
  });
  describe('in a zone with DST (America/New_York)', () => {
    const tz = process.env.TZ;
    // Node reads TZ again when it is set; the other cases build their dates in the zone they run in, so they hold in any zone
    beforeAll(() => { process.env.TZ = 'America/New_York'; });
    afterAll(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });
    it('across the 23-hour day: Mar 8 00:10 seen Mar 9 00:30 is "yesterday" [red if: yesterday is now minus 24 hours]', () => {
      expect(new Date(2026, 2, 9, 0, 30).getTime() - new Date(2026, 2, 8, 0, 10).getTime(), 'the fixture: under 24 h apart').toBeLessThan(86_400_000);
      expect(dayOf(new Date(2026, 2, 8, 0, 10).toISOString(), new Date(2026, 2, 9, 0, 30))).toBe('yesterday');
      expect(dayOf(new Date(2026, 2, 7, 23, 50).toISOString(), new Date(2026, 2, 9, 0, 30))).toBe('Mar 7');
    });
    it('across the 25-hour day: Nov 1 23:50 seen Nov 2 23:40 is "yesterday", Oct 31 23:50 is the date [red if: yesterday is a 24-hour window]', () => {
      expect(new Date(2026, 10, 2, 23, 40).getTime() - new Date(2026, 10, 1, 0, 10).getTime(), 'the fixture: over 24 h apart').toBeGreaterThan(86_400_000 + 3_600_000);
      expect(dayOf(new Date(2026, 10, 1, 0, 10).toISOString(), new Date(2026, 10, 2, 23, 40))).toBe('yesterday');
      expect(dayOf(new Date(2026, 9, 31, 23, 50).toISOString(), new Date(2026, 10, 2, 0, 10))).toBe('Oct 31');
    });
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
  const base = { state: 'linked' as const, linkHealth: 'ok', syncRequestedAt: null as string | null, lastBatch: null };
  it('follows the state first, then health, then the batch [red if: a stale link reads Connected, or unlinking reads Syncing]', () => {
    expect(badgeOf(base).label).toBe('Connected');
    expect(badgeOf({ ...base, syncRequestedAt: '2026-12-01T10:00:00.000Z' }).label).toBe('Syncing');
    expect(badgeOf({ ...base, linkHealth: 'token_expired' }).label).toBe('Needs attention');
    expect(badgeOf({ ...base, lastBatch: { status: 'failed', startedAt: '', finishedAt: null, inserted: 0, duplicate: 0 } }).label).toBe('Last sync failed');
    expect(badgeOf({ ...base, state: 'unlinking', syncRequestedAt: '2026-12-01T10:00:00.000Z' }).label).toBe('Unlinking');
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
  it('Needs attention says why, by link health, and the action by who may unlink [red if: a value shows another value’s words, or the owner’s action is shown to a manager]', () => {
    const c = { providerName: 'Coinbase', linkHealth: 'token_expired', canUnlink: true };
    expect(attention(c, 'Family Trust', at(11, 3), now)).toEqual({
      title: 'Coinbase sign-in expired',
      body: 'Coinbase asks you to sign in again from time to time. Until then nothing new is imported; the last import was Dec 3. Unlink it and connect again; what is already imported stays.',
    });
    expect(attention({ ...c, canUnlink: false }, 'Family Trust', null, now).body).toBe(
      'Coinbase asks you to sign in again from time to time. Until then nothing new is imported. An owner or manager of Family Trust can unlink it and connect again; what is already imported stays.',
    );
    expect(attention({ ...c, linkHealth: 'principal_invalid' }, 'Family Trust', at(11, 3), now)).toEqual({
      title: 'The member who linked Coinbase can no longer import',
      body: 'Imports run as the member who linked it, and that member is no longer a manager or owner of Family Trust. Nothing new is imported; the last import was Dec 3. Unlink it and connect again; what is already imported stays.',
    });
    expect(attention({ ...c, linkHealth: 'stale' }, 'Family Trust', at(11, 3), now)).toEqual({
      title: 'No new data from Coinbase',
      body: 'Coinbase hasn’t sent anything new since Dec 3. It may be a delay at the provider; imports keep trying on their own. If it stays like this for days, unlink it and connect again; what is already imported stays.',
    });
    expect(attention({ ...c, linkHealth: 'whatever' }, 'Family Trust', at(11, 3), now)).toEqual({
      title: 'Coinbase needs attention',
      body: 'Imports from Coinbase have stopped; the last import was Dec 3. Unlink it and connect again; what is already imported stays.',
    });
  });
  // POLY-205 §9: the key_unavailable text is DESIGN 5.19 (#attention-key), not the ruling's draft. Apostrophes are compared straight.
  it('key_unavailable says the key is gone, when it clears, and why an unlink stays Unlinking; the action follows who may unlink [red if: it falls to the generic words]', () => {
    const c = { providerName: 'Coinbase', linkHealth: 'key_unavailable', canUnlink: true };
    const straight = (t: string) => t.replaceAll('’', "'");
    const r = attention(c, 'Family Trust', at(11, 3), now);
    expect(straight(r.title)).toBe("Coinbase can't import right now");
    const body = straight(r.body);
    expect(body).toContain("The encryption key that protects this connection's sign-in is no longer on the server, so Polycarpic can't use the sign-in.");
    expect(body).toContain('Nothing new is imported; the last import was Dec 3.');
    expect(body).toContain('If the person who runs Polycarpic puts the same key back, this clears on its own.');
    expect(body).toContain('Otherwise, unlink it and connect again; what is already imported stays.');
    expect(body).toContain("Until the key is back, Polycarpic can't revoke its own access at Coinbase, so an unlink stays at Unlinking. To end that access now, remove Polycarpic in the Coinbase account's own settings.");
    const m = straight(attention({ ...c, canUnlink: false }, 'Family Trust', null, now).body);
    expect(m).toContain('Otherwise, an owner or manager of Family Trust can unlink it and connect again; what is already imported stays.');
    expect(m).not.toContain('the last import was');
    // beside it: an unknown value still gets the generic words
    expect(attention({ ...c, linkHealth: 'whatever' }, 'Family Trust', at(11, 3), now).title).toBe('Coinbase needs attention');
  });
  // POLY-205, DESIGN 5.19 #link-off-unlinking (56578964): while linkOn is false an Unlinking card's line is exactly this, replacing both the normal and the slow line.
  it('the Unlinking line while linking is off is the ruled sentence and differs from the normal and the slow line; those two are unchanged [red if: the off line is missing, reworded, or the others change]', () => {
    expect(unlinkingOffLine('Persona 1')).toBe('Revoking access at Persona 1. Imports have stopped. This may wait until connecting is switched back on, then finishes on its own; nothing more is needed from you.');
    expect(unlinkingOffLine('Persona 1')).not.toBe(unlinkingLine('Persona 1'));
    expect(unlinkingOffLine('Persona 1')).not.toBe(unlinkingSlowLine('Persona 1'));
    expect(unlinkingLine('Persona 1')).toBe('Revoking access at Persona 1. Imports have stopped. This usually takes under a minute; you can leave this page.');
    expect(unlinkingSlowLine('Persona 1')).toContain('Still revoking access at Persona 1.');
  });
  it('the unlinked banner ends at the books when no account was tracked, and counts them otherwise [red if: a zero is printed]', () => {
    expect(unlinkedBanner('Persona 1', 3)).toBe('Persona 1 unlinked. Its access was revoked at the provider. What it imported stays in the books, and its 3 tracked accounts stay in Custodial Accounts.');
    expect(unlinkedBanner('Persona 1', 0)).toBe('Persona 1 unlinked. Its access was revoked at the provider. What it imported stays in the books.');
  });
  it('an unlink refusal says what happened by status [red if: a 429 or 404 reads as a plain failure]', () => {
    expect(unlinkError(429, 'Persona 1', 'Family Trust').title).toBe('Too many tries');
    expect(unlinkError(404, 'Persona 1', 'Family Trust').title).toBe('You can’t unlink this connection now');
    expect(unlinkError(500, 'Persona 1', 'Family Trust').title).toBe('Couldn’t unlink Persona 1');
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
});

// POLY-204 D9 (ruling §5): a `stale` connection shows no warning while the entity's schedule is Off; every other health still does.
import { shownHealth } from './copy';
describe('D9: stale is not shown under Off', () => {
  const linked = { state: 'linked', syncRequestedAt: null, lastBatch: null } as const;
  it('stale under Off reads ok and badges Connected; stale with a schedule reads stale and badges Needs attention  [red if: Off is ignored]', () => {
    expect(shownHealth('stale', true)).toBe('ok');
    expect(shownHealth('stale', false)).toBe('stale');
    expect(badgeOf({ ...linked, linkHealth: 'stale' }, true).label).toBe('Connected');
    expect(badgeOf({ ...linked, linkHealth: 'stale' }, false).label).toBe('Needs attention');
  });
  it('every other unhealthy state still shows under Off  [red if: Off hides a real fault]', () => {
    for (const h of ['token_expired', 'principal_invalid', 'key_unavailable']) {
      expect(shownHealth(h, true), h).toBe(h);
      expect(badgeOf({ ...linked, linkHealth: h }, true).label, h).toBe('Needs attention');
    }
  });
});

// POLY-204 lead decision: under Off the "Next import" line shows only on a linked, healthy card; a stale card (D9 hides its warning) has no Sync now.
import { showsNextImport } from './copy';
describe('the Off card\u2019s Next import line', () => {
  it('shows only under Off on a linked card whose link is ok  [red if: a stale or unhealthy card promises a press that has no button]', () => {
    expect(showsNextImport({ state: 'linked', linkHealth: 'ok' }, true)).toBe(true);
    expect(showsNextImport({ state: 'linked', linkHealth: 'ok' }, false)).toBe(false);
    expect(showsNextImport({ state: 'linked', linkHealth: 'stale' }, true)).toBe(false);
    expect(showsNextImport({ state: 'linked', linkHealth: 'token_expired' }, true)).toBe(false);
    expect(showsNextImport({ state: 'unlinking', linkHealth: 'ok' }, true)).toBe(false);
  });
});
