import { describe, expect, it } from 'vitest';
import { hasPassword, linkedLine, onlyWayInHelp, providerRows } from './provider-rows.ts';

const acct = (providerId: string) => ({ id: `row-${providerId}`, providerId, createdAt: '2026-11-12T01:00:00.000Z' });

describe('the Settings provider rows', () => {
  it('lists only configured providers, in order, linked or not', () => {
    expect(providerRows(['github', 'google'], [acct('credential'), acct('github')])).toEqual([
      { provider: 'google', account: null, onlyWayIn: false },
      { provider: 'github', account: acct('github'), onlyWayIn: false },
    ]);
    expect(providerRows([], [acct('google')])).toEqual([]);
  });
  it('marks the only way in: one account and no password', () => {
    expect(providerRows(['google', 'github'], [acct('google')]).map((r) => r.onlyWayIn)).toEqual([true, false]);
    expect(providerRows(['google', 'github'], [acct('google'), acct('github')]).map((r) => r.onlyWayIn)).toEqual([false, false]);
    expect(hasPassword([acct('google')])).toBe(false);
    expect(hasPassword([acct('credential')])).toBe(true);
  });
  it('names the other provider only when it is offered', () => {
    expect(onlyWayInHelp('google', ['google', 'github'])).toBe('Your only way to sign in. Link GitHub first, so you keep a way in.');
    expect(onlyWayInHelp('google', ['google'])).toBe('This is your only way to sign in, so it stays linked.');
  });
  it('writes the linked line as DESIGN has it, without a date when there is none', () => {
    expect(linkedLine('2026-11-12T01:00:00.000Z')).toBe('Linked Nov 12, 2026.');
    for (const v of [undefined, '', 'nonsense']) expect(linkedLine(v)).toBe('Linked.');
  });
});
