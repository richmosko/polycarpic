// POLY-204 ruling §3 (a7ce38417): the schedule's shared constants (./schedule.ts, new), the provider allowance on the registry
// (./adapters.ts), and the ask-again window (./list.ts). Titles end [red if: <wrong build>].
// Red today: ./schedule.ts, providerSyncAllowance and ASK_AGAIN_AFTER_MS do not exist.
import { describe, expect, it } from 'vitest';
import { isFakeProvider, LINKABLE_PROVIDERS, providerSyncAllowance } from './adapters.ts';
import { ASK_AGAIN_AFTER_MS } from './list.ts';
import { DEFAULT_IMPORT_SCHEDULE, IMPORT_SCHEDULES, SCHEDULE_SECONDS, SYNC_RESERVE_PER_DAY } from './schedule.ts';

describe('the import schedule choices (the Principal, 2026-12-17)', () => {
  it('are exactly 6h, 12h, daily, off in that order, default 6h  [red if: Every 2 hours is offered, or the default is another]', () => {
    expect([...IMPORT_SCHEDULES]).toEqual(['6h', '12h', 'daily', 'off']);
    expect(DEFAULT_IMPORT_SCHEDULE).toBe('6h');
  });
  it('carry their seconds; off has none  [red if: a floor below 6 h, or off is given an interval]', () => {
    expect(SCHEDULE_SECONDS).toEqual({ '6h': 21_600, '12h': 43_200, daily: 86_400 });
    expect(Object.hasOwn(SCHEDULE_SECONDS, 'off')).toBe(false);
    expect(Math.min(...Object.values(SCHEDULE_SECONDS) as number[])).toBe(21_600);
  });
});

describe('R3: every linkable provider declares its sync allowance', () => {
  it('the fake family is 24 a day with a 600 s gap  [red if: a persona is missed, or the numbers differ from the ruling]', () => {
    for (const p of LINKABLE_PROVIDERS.filter((x) => isFakeProvider(x.id))) expect(providerSyncAllowance(p.id), p.id).toEqual({ perDay: 24, minGapSeconds: 600 });
  });
  it('every registry entry carries `sync` itself (required by the type), and the lookup returns it  [red if: the allowance is a lookup table apart from the registry]', () => {
    for (const p of LINKABLE_PROVIDERS) {
      const own = (p as unknown as { sync: unknown }).sync;
      expect(own, p.id).toEqual(providerSyncAllowance(p.id));
    }
  });
  it('an id outside the registry fails safe: 1 a day, 86400 s, never a throw  [red if: an unknown provider is unbounded or throws]', () => {
    expect(providerSyncAllowance('plaid-not-yet')).toEqual({ perDay: 1, minGapSeconds: 86_400 });
    expect(providerSyncAllowance('')).toEqual({ perDay: 1, minGapSeconds: 86_400 });
  });
  it('SC5: the reserve is 4 (the most a schedule runs a day) and every declared provider has perDay >= 5  [red if: the reserve moves, or a provider leaves Sync now no share]', () => {
    expect(SYNC_RESERVE_PER_DAY).toBe(4);
    expect(86_400 / SCHEDULE_SECONDS['6h']).toBe(SYNC_RESERVE_PER_DAY);
    for (const p of LINKABLE_PROVIDERS) expect(providerSyncAllowance(p.id).perDay, p.id).toBeGreaterThanOrEqual(SYNC_RESERVE_PER_DAY + 1);
  });
  it('SC4: the lookup never returns undefined or a non-positive value, for any id  [red if: `?? undefined` for an unknown id]', () => {
    for (const id of ['fake', 'nope', '', 'FAKE', 'fake-persona-999']) {
      const a = providerSyncAllowance(id);
      expect(Number.isInteger(a.perDay) && a.perDay >= 1, id).toBe(true);
      expect(Number.isInteger(a.minGapSeconds) && a.minGapSeconds >= 1, id).toBe(true);
    }
  });
});

describe('ask-again (POLY-204 scope 5)', () => {
  it('the server window is 120 s (apps/web unlink-reread.test.ts pins the browser window to it)  [red if: the window is another length]', () => {
    expect(ASK_AGAIN_AFTER_MS).toBe(120_000);
  });
});
