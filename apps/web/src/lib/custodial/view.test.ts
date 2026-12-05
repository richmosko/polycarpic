// POLY-108 (arch-ruling Addendum 3 item 3): one source for the empty view. A page with no current entity and an entity with no
// accounts get the same totals, because EMPTY_VIEW is what the roll-up of nothing gives. Titles end [red if: <mutation>].
import { rollUp } from '@poly/ledger';
import { describe, expect, it } from 'vitest';
import { EMPTY_VIEW, viewOf } from './view.ts';

describe('EMPTY_VIEW', () => {
  it('equals the view of rollUp([]): zero totals, owed and net null, netOf market, no groups  [red if: it keeps its own null totals]', () => {
    expect(EMPTY_VIEW).toEqual(viewOf(rollUp([])));
    expect(EMPTY_VIEW.totals).toEqual({ count: 0, market: '0.0000', book: '0.0000', cash: '0.0000', unrealized: '0.0000', owed: null, net: null, netOf: 'market' });
  });
});
