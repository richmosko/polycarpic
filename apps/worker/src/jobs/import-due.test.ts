// POLY-204 ruling §3 (a7ce38417): the pure due decision. isDue(setting, lastRunAt, now) in ./import-due.ts, steps in the ruled order:
// (1) min gap since the last run → false; (2) the per-day allowance's oldest counted run inside 24 h → false; (3) a sync request or a pending
// first import → true unless the reserve is spent (perDay <= SYNC_RESERVE_PER_DAY, or reserveRunAt inside 24 h: SC5, ruling §6); (4) off → false;
// (5) never run → true; (6) now - lastRunAt >= the schedule's seconds → true (equal is due). Ruling @ 7830c38a4.
// Titles end [red if: <wrong build>]. Red today: ./import-due.ts does not exist.
import { describe, expect, it } from 'vitest';
import { isDue, type DueSetting } from './import-due.ts';

const NOW = new Date('2026-12-18T12:00:00Z');
const ago = (s: number): Date => new Date(NOW.getTime() - s * 1000);
const H = 3600;
const ALLOW = { perDay: 24, minGapSeconds: 600 };
const set = (o: Partial<DueSetting> = {}): DueSetting => ({ schedule: '6h', syncRequested: false, firstImportPending: false, allowanceRunAt: null, reserveRunAt: null, allowance: ALLOW, ...o });

describe('the schedule (steps 4–6)', () => {
  it.each([
    ['6h', 6 * H - 1, false], ['6h', 6 * H, true], ['6h', 6 * H + 1, true],
    ['12h', 12 * H - 1, false], ['12h', 12 * H, true],
    ['daily', 24 * H - 1, false], ['daily', 24 * H, true],
  ] as const)('%s, last run %i s ago → %s  [red if: the boundary is > not >=, or the seconds are wrong]', (schedule, secs, due) => {
    expect(isDue(set({ schedule }), ago(secs), NOW)).toBe(due);
  });

  it('a connection never run is due on 6h, 12h and daily  [red if: a null lastRunAt is read as not due]', () => {
    for (const schedule of ['6h', '12h', 'daily'] as const) expect(isDue(set({ schedule }), null, NOW), schedule).toBe(true);
  });

  it('off is never due by schedule: not when never run, not after a year  [red if: off falls through to step 5 or 6]', () => {
    expect(isDue(set({ schedule: 'off' }), null, NOW)).toBe(false);
    expect(isDue(set({ schedule: 'off' }), ago(365 * 24 * H), NOW)).toBe(false);
  });
});

describe('a sync request and a pending first import (step 3)', () => {
  it('a sync request is due 1 s after the gap, under every schedule, off included  [red if: the request is ignored, or off is checked first]', () => {
    for (const schedule of ['6h', '12h', 'daily', 'off'] as const) expect(isDue(set({ schedule, syncRequested: true }), ago(600), NOW), schedule).toBe(true);
  });

  it('a pending first import is due under off and on a run 1 h ago (lead decision 2)  [red if: off wins over a first import]', () => {
    expect(isDue(set({ schedule: 'off', firstImportPending: true }), ago(H), NOW)).toBe(true);
    expect(isDue(set({ schedule: 'daily', firstImportPending: true }), null, NOW)).toBe(true);
  });
});

describe('the allowance bounds every run (steps 1–2, R3)', () => {
  it('inside the min gap nothing is due: a sync request, a first import, a never-run schedule  [red if: step 3 comes before step 1]', () => {
    const last = ago(599);
    expect(isDue(set({ syncRequested: true }), last, NOW)).toBe(false);
    expect(isDue(set({ firstImportPending: true, schedule: 'off' }), last, NOW)).toBe(false);
    expect(isDue(set({ syncRequested: true }), ago(600), NOW), 'exactly the gap is outside it').toBe(true);
  });

  it('the gap is the provider\'s: a 3600 s gap refuses at 1800 s  [red if: the gap is a constant]', () => {
    expect(isDue(set({ syncRequested: true, allowance: { perDay: 24, minGapSeconds: 3600 } }), ago(1800), NOW)).toBe(false);
    expect(isDue(set({ syncRequested: true, allowance: { perDay: 24, minGapSeconds: 60 } }), ago(1800), NOW)).toBe(true);
  });

  it('allowanceRunAt inside 24 h refuses even a sync request; at 24 h it admits  [red if: the per-day count is skipped for asked runs]', () => {
    expect(isDue(set({ syncRequested: true, allowanceRunAt: ago(24 * H - 1) }), ago(7 * H), NOW)).toBe(false);
    expect(isDue(set({ firstImportPending: true, allowanceRunAt: ago(H) }), ago(7 * H), NOW)).toBe(false);
    expect(isDue(set({ allowanceRunAt: ago(23 * H) }), ago(7 * H), NOW), 'a scheduled run too').toBe(false);
    expect(isDue(set({ syncRequested: true, allowanceRunAt: ago(24 * H) }), ago(7 * H), NOW)).toBe(true);
  });

  it('a null lastRunAt skips step 1 and a null allowanceRunAt skips step 2  [red if: null is read as now]', () => {
    expect(isDue(set({ syncRequested: true, allowanceRunAt: null }), null, NOW)).toBe(true);
  });
});

describe('SC5: the reserve keeps 4 runs a day for the schedule', () => {
  it('a sync request or a first import with reserveRunAt inside 24 h is not due by step 3; under off it is not due at all  [red if: user-caused runs spend the schedule\'s share]', () => {
    expect(isDue(set({ syncRequested: true, reserveRunAt: ago(H) }), ago(H), NOW), '6h, last run 1 h ago: the schedule does not make it due either').toBe(false);
    expect(isDue(set({ firstImportPending: true, schedule: 'off', reserveRunAt: ago(23 * H) }), ago(H), NOW)).toBe(false);
    expect(isDue(set({ syncRequested: true, schedule: 'off', reserveRunAt: ago(24 * H) }), ago(H), NOW), 'at 24 h the reserve is free again').toBe(true);
  });
  it('the schedule still runs when the reserve is spent: 6h, last run 7 h ago, reserveRunAt 1 h ago → due  [red if: the reserve also stops scheduled runs]', () => {
    expect(isDue(set({ syncRequested: true, reserveRunAt: ago(H) }), ago(7 * H), NOW)).toBe(true);
    expect(isDue(set({ reserveRunAt: ago(H) }), null, NOW), 'never run, no request').toBe(true);
  });
  it('a provider with perDay <= 4 never makes a run due by step 3; with 5 it does  [red if: the reserve is compared with < or ignores perDay]', () => {
    expect(isDue(set({ syncRequested: true, schedule: 'off', allowance: { perDay: 4, minGapSeconds: 60 } }), null, NOW)).toBe(false);
    expect(isDue(set({ firstImportPending: true, schedule: 'off', allowance: { perDay: 4, minGapSeconds: 60 } }), null, NOW)).toBe(false);
    expect(isDue(set({ syncRequested: true, schedule: 'off', allowance: { perDay: 5, minGapSeconds: 60 } }), null, NOW)).toBe(true);
  });
});

describe('SC4: an unknown provider fails safe (1 a day, 86400 s)', () => {
  it('a batch 1 s ago, a sync request and a first import: not due; never run under 6h: due by schedule, and a sync request alone under off: not due  [red if: the allowance fails open]', () => {
    const UNKNOWN = { perDay: 1, minGapSeconds: 86_400 };
    expect(isDue(set({ allowance: UNKNOWN, syncRequested: true, firstImportPending: true }), ago(1), NOW)).toBe(false);
    expect(isDue(set({ allowance: UNKNOWN }), null, NOW)).toBe(true);
    expect(isDue(set({ allowance: UNKNOWN, schedule: 'off', syncRequested: true }), null, NOW)).toBe(false);
  });
});

describe('purity', () => {
  it('reads the given now, not the clock: the same inputs at a later now differ  [red if: isDue calls Date.now()]', () => {
    const last = new Date('2026-01-01T00:00:00Z');
    expect(isDue(set(), last, new Date('2026-01-01T05:59:59Z'))).toBe(false);
    expect(isDue(set(), last, new Date('2026-01-01T06:00:00Z'))).toBe(true);
  });
});
