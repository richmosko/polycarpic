import { describe, expect, it } from 'vitest';
import { side } from './place';

// viewport 800 tall, gap 6, edge 8: room below an anchor ending at `bottom` is 800 - bottom - 14; above one starting at `top`, top - 14.
describe('side: under the anchor when it fits, above when only that fits, else the larger side capped', () => {
  it('fits below', () => expect(side(300, 100, 140, 800, 6)).toEqual({ side: 'below', cap: null }));
  it('no room below, room above', () => expect(side(300, 600, 640, 800, 6)).toEqual({ side: 'above', cap: null }));
  it('neither fits: the larger side, capped', () => {
    expect(side(700, 500, 540, 800, 6)).toEqual({ side: 'above', cap: 486 });
    expect(side(700, 200, 240, 800, 6)).toEqual({ side: 'below', cap: 546 });
  });
});
