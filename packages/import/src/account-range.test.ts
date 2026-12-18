// POLY-253d (seams § 3): the range one tracked account is read over. Later runs read the poll's window; the first import after a feed is mapped reads from the
// feed start, capped at the provider's declared depth, and never less than the window. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { accountRange } from './ingest.ts';

const WINDOW = { from: '2026-11-17', to: '2026-12-17' }; // the poll's 30 days

describe('accountRange', () => {
  it('no first import pending: the window, unchanged  [red if: a later run reads more than its 30 days]', () => {
    expect(accountRange(WINDOW, null, 730)).toEqual(WINDOW);
    expect(accountRange(WINDOW, null, null)).toEqual(WINDOW);
  });
  it('a feed start older than the window and inside the depth: from the feed start  [red if: the first import reads only 30 days (the POLY-253 fault)]', () => {
    expect(accountRange(WINDOW, '2025-06-01', 730)).toEqual({ from: '2025-06-01', to: '2026-12-17' });
  });
  it('a feed start older than the depth: from the window end less the depth  [red if: the cap is missing, or counted from the window start]', () => {
    expect(accountRange(WINDOW, '2020-01-01', 730)).toEqual({ from: '2024-12-17', to: '2026-12-17' });
    expect(accountRange(WINDOW, '2024-12-17', 730)).toEqual({ from: '2024-12-17', to: '2026-12-17' });
    expect(accountRange(WINDOW, '2024-12-16', 730)).toEqual({ from: '2024-12-17', to: '2026-12-17' });
  });
  it('a feed start inside the window: the window, never narrower  [red if: a recent feed start shortens the read]', () => {
    expect(accountRange(WINDOW, '2026-12-10', 730)).toEqual(WINDOW);
    expect(accountRange(WINDOW, '2026-12-10', 5)).toEqual(WINDOW);
  });
  it('a provider that declares no depth: from the feed start, uncapped  [red if: no depth is read as zero days]', () => {
    expect(accountRange(WINDOW, '2023-03-04', null)).toEqual({ from: '2023-03-04', to: '2026-12-17' });
  });
  it('the cap counts days across a leap year  [red if: the cap is computed in months or 365-day years]', () => {
    expect(accountRange({ from: '2028-02-01', to: '2028-03-02' }, '2020-01-01', 366)).toEqual({ from: '2027-03-02', to: '2028-03-02' });
  });
});
