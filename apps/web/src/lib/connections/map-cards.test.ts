// POLY-253: the map cards' decisions and words (DESIGN 5.19, connections.html #map-attach … #change-create). Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { blockOf, connectedToast, CREATE, createSummary, createValues, daysBack, depthWords, feedStartInfo, feedStartOf, footerCount, initCards, needOf, partialBox, preselect, refusalWords, saveCheckAction, saveNote, sentStart, sentType } from './map-cards';
import type { MappedAccount, Target } from './types';

const today = '2026-12-17';
const hand = { openStart: null, latestHand: { date: '2026-12-01', journalNumber: '231' }, lastEnd: null, lastFeed: null };
const empty = { openStart: null, latestHand: null, lastEnd: null, lastFeed: null };
const fed = { ...empty, openStart: '2025-03-03' };
const targets: Target[] = [
  { id: 't1', name: 'Primary Checking', mask: '··1234', feed: hand },
  { id: 't2', name: 'Savings', mask: '··5678', feed: fed },
  { id: 't3', name: 'Visa', mask: '··2208', feed: empty },
  { id: 't4', name: 'Twin A', mask: '··9999', feed: empty },
  { id: 't5', name: 'Twin B', mask: '··9999', feed: empty },
];
const acct = (id: string, numberMask: string | null, extra: Partial<MappedAccount> = {}): MappedAccount => ({ id, name: `Acct ${id}`, numberMask, tracked: true, custodialAccountId: null, ...extra });

describe('preselection', () => {
  it('the one account with the same last four, else Create; two matches or a fed match start on Not tracked [red if: an ambiguous or fed match is chosen, or no match is left Not tracked]', () => {
    expect(preselect([acct('a', '1234'), acct('b', '5678'), acct('c', '9999'), acct('d', '0000'), acct('e', null)], targets)).toEqual({ a: 't1', b: '', c: '', d: CREATE, e: CREATE });
  });
  it('a match already taken by an earlier card starts the next on Not tracked [red if: two cards import into one account]', () => {
    expect(preselect([acct('a', '1234'), acct('b', '1234')], targets)).toEqual({ a: 't1', b: '' });
  });
});

describe('Feed start', () => {
  it('nothing posted and a declared depth: Earliest available date checked, the date today less the depth [red if: the box starts unchecked or the date is not the depth back]', () => {
    expect(feedStartOf(empty, 730, today)).toEqual({ earliestOffered: true, earliest: true, date: '2024-12-17', min: null });
    expect(feedStartOf(undefined, 730, today).earliest).toBe(true);
  });
  it('entries by hand: date only, the day after the latest, the checkbox off [red if: an account with entries is offered the earliest date]', () => {
    expect(feedStartOf(hand, 730, today)).toEqual({ earliestOffered: false, earliest: false, date: '2026-12-02', min: '2026-12-02' });
  });
  it('no declared depth: the checkbox off and the date 30 days back [red if: a depth is guessed]', () => {
    expect(feedStartOf(undefined, null, today)).toEqual({ earliestOffered: false, earliest: false, date: '2026-11-17', min: null });
  });
  it('sends the shown date, the depth back when checked [red if: the earliest date is not what is sent]', () => {
    expect(sentStart({ earliest: true, date: '' }, 730, today)).toBe('2024-12-17');
    expect(sentStart({ earliest: false, date: '2026-12-05' }, 730, today)).toBe('2026-12-05');
    expect(daysBack(today, 30)).toBe('2026-11-17');
  });
  it('its (i) in the drawing’s words [red if: the depth or the date drifts]', () => {
    const e = feedStartInfo({ provider: 'Persona 1', name: 'High-Yield Savings', feed: undefined, historyDays: 730, today });
    expect(`${e.strong}${e.rest}`).toBe('Earliest available date is Dec 17, 2024: Persona 1 shares 24 months of history, so the feed brings in everything it has.');
    const h = feedStartInfo({ provider: 'Persona 1', name: 'Primary Checking', feed: hand, historyDays: 730, today });
    expect(`${h.strong}${h.rest}`).toBe('Only a date here. Primary Checking has entries by hand up to Dec 1, 2026 (JE-000231), so its feed starts after them, not at the earliest available date.');
    expect(depthWords(14)).toBe('14 days');
  });
});

describe('Create new account', () => {
  it('filled from the feed; institution from the provider when none is sent; a type outside the five is never kept [red if: a sent type is trusted or guessed]', () => {
    expect(createValues(acct('a', '8820', { name: 'High-Yield Savings', accountType: 'savings' }), 'Persona 1')).toEqual({ name: 'High-Yield Savings', institution: 'Persona 1', accountType: 'savings', numberLast4: '8820' });
    expect(createValues(acct('a', '3096', { accountType: 'tax_authority', institutionName: ' Bank Q ' }), 'Persona 1')).toMatchObject({ institution: 'Bank Q', accountType: '' });
    expect(sentType('loan')).toBe('');
    expect(createSummary({ name: 'High-Yield Savings', institution: 'Persona 1', accountType: 'savings', numberLast4: '' })).toBe('Savings · Persona 1 · named High-Yield Savings');
  });
  it('a missing type blocks Save with the footer hint [red if: a created account saves with no type]', () => {
    const cards = initCards([acct('a', '3096', { name: 'Rewards Visa' })], targets, 730, today, 'Persona 1');
    expect(cards.a!.open).toBe(true);
    expect(blockOf([needOf('a', cards.a!, targets, false, 'Rewards Visa')], cards, { historyDays: 730, today, refusedDays: {} })).toBe('Choose an account type for Rewards Visa to save.');
    cards.a!.create.accountType = 'credit_card';
    expect(blockOf([needOf('a', cards.a!, targets, false, 'Rewards Visa')], cards, { historyDays: 730, today, refusedDays: {} })).toBe('');
  });
});

describe('words', () => {
  it('the save line, footer, check, partial box and toast as drawn [red if: a count or word drifts]', () => {
    expect(saveNote(2, 4)).toEqual({ strong: 'Nothing is added or linked until you press Save.', rest: ' Then: 2 new accounts, 4 feeds.' });
    expect(saveNote(1, 1).rest).toBe(' Then: 1 new account, 1 feed.');
    expect(footerCount(4, 4, 2, null)).toBe('4 of 4 tracked · 2 new');
    expect(footerCount(4, 4, 2, 2)).toBe('4 of 4 tracked · 2 still to save');
    expect(saveCheckAction(3, 4)).toBe('Adding 3 custodial accounts and starting 4 feeds');
    expect(partialBox(2, 4)).toEqual({ title: '2 of 4 saved', body: 'The other 2 say why on their rows. Fix them, then press Save again; what was saved stays saved.' });
    expect(connectedToast('Persona 1', 4, 3)).toBe('Persona 1 connected: 4 accounts tracked, 3 added to Custodial Accounts.');
  });
  it('each refusal names the account [red if: a refused card does not say which account or why]', () => {
    expect(refusalWords({ kind: 'hand_entry_after', name: 'Primary Checking', date: '2026-12-12' }).strong).toBe('Primary Checking was not linked.');
    expect(needOf('n', { ...initCards([acct('n', null)], targets, 730, today, 'Persona 1').n!, choice: '' }, targets, false, 'Everyday Checking').name).toBe('Everyday Checking');
    // POLY-221 C1: a failed or lost create cannot say whether it was added [red if: the old "wasn't added" words, which a lost answer makes false]
    expect(refusalWords({ kind: 'create_failed', name: 'Rewards Visa' })).toEqual({
      strong: 'Rewards Visa may not have been added.',
      rest: ' The server didn’t confirm the save, so it may or may not have gone through. Press Save again: if it was added, it is kept as it is and not added twice.',
    });
  });
});
