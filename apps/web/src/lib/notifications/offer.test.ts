import { describe, expect, it } from 'vitest';
import { claimIntent, holdIntent, holdOnClick, inviter, onNavigation, type MyOffer } from './offer';

describe('a press carried to the invitation page (seceng on architect item 3)', () => {
  const click = (over: Partial<MouseEvent> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...over }) as MouseEvent;
  const row = { id: 'a', role: 'viewer' } as MyOffer;
  it('fires once, and only on the row with the same id [red if: a second visit, or another offer, starts an accept]', () => {
    holdIntent('a', 'accept');
    expect(claimIntent({ ...row, id: 'b' })).toBeNull();
    expect(claimIntent(row)).toBeNull();
    holdIntent('a', 'accept');
    expect(claimIntent(row)).toBe('accept');
    expect(claimIntent(row)).toBeNull();
  });
  it('never accepts an owner offer: the page waits for a press [red if: the owner role is accepted on arrival]', () => {
    holdIntent('a', 'accept');
    expect(claimIntent({ ...row, role: 'owner' })).toBeNull();
    expect(claimIntent(row)).toBeNull();
  });
  it('is dropped with no row', () => {
    holdIntent('a', 'accept');
    expect(claimIntent(null)).toBeNull();
    expect(claimIntent(row)).toBeNull();
  });
  it('is dropped by any other navigation, back and forward included [red if: a later visit fires it]', () => {
    holdIntent('a', 'accept');
    onNavigation('link', '/invitation/a');
    expect(claimIntent(row)).toBe('accept');
    for (const [type, to] of [['link', '/entities'], ['goto', '/invitation/b'], ['popstate', '/invitation/a'], ['leave', null]] as const) {
      holdIntent('a', 'accept');
      onNavigation(type, to);
      expect(claimIntent(row), `${type} ${to}`).toBeNull();
    }
  });
  it('is held only by a plain click, which navigates this tab [red if: a new-tab click leaves it waiting here]', () => {
    for (const over of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
      holdOnClick(click(over), 'a', 'accept');
      expect(claimIntent(row), JSON.stringify(over)).toBeNull();
    }
    holdOnClick(click(), 'a', 'accept');
    expect(claimIntent(row)).toBe('accept');
  });
});

describe('the inviter', () => {
  it('is Someone when the stripped name is empty [red if: a sentence starts with nothing]', () => {
    expect(inviter({ inviterName: '' } as MyOffer)).toBe('Someone');
    expect(inviter({ inviterName: 'Rich Mosko' } as MyOffer)).toBe('Rich Mosko');
  });
});
