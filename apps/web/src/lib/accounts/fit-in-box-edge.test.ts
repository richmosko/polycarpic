// POLY-262: the picker list stays inside the page's right edge (Bank categories at desktop) — frontend-lead's unit test for the rule.
import { describe, expect, it } from 'vitest';
import { endsPastRight } from './fit-in-box';

describe('endsPastRight', () => {
  it('a 352px list from a field at 929px in a 1280px page runs past the edge, so it aligns right  [red if: the list keeps its left edge]', () => {
    expect(endsPastRight(929, 352, 1280, 8)).toBe(true);
  });
  it('a list that fits, or ends exactly at the margin, keeps its left edge', () => {
    expect(endsPastRight(349, 613, 1280, 8)).toBe(false);
    expect(endsPastRight(920, 352, 1280, 8)).toBe(false);
  });
});
