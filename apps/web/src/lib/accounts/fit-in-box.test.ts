import { describe, expect, it } from 'vitest';
import { fitIn } from './fit-in-box';

// A dialog body from 100 to 744; the field spans 450..490 (the journal entry's line 1 at 1440×900).
describe('fitIn: the list stays inside the dialog body', () => {
  it('opens below when it fits there', () => expect(fitIn(200, 450, 490, 100, 744, 4)).toEqual({ side: 'below', cap: null }));
  it('opens above when it does not fit below and fits above', () => expect(fitIn(300, 450, 490, 100, 744, 4)).toEqual({ side: 'above', cap: null }));
  it('neither side: the side with more room, capped to it', () => {
    const p = fitIn(400, 450, 490, 100, 744, 4);
    expect(p.side).toBe('above');
    expect(p.cap).toBe(450 - 100 - 4 - 8);
  });
  it('below wins with more room, and the cap is the dialog bottom, not the viewport', () => {
    const p = fitIn(600, 200, 240, 100, 744, 4);
    expect(p).toEqual({ side: 'below', cap: 744 - 240 - 4 - 8 });
  });
  it('the cap never goes under about five rows and the search field', () => expect(fitIn(600, 130, 170, 100, 400, 4).cap).toBe(220));
});
