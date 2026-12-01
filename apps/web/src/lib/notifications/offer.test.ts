import { describe, expect, it } from 'vitest';
import { claimIntent, holdIntent } from './offer';

describe('a press carried to the invitation page', () => {
  it('is taken once, and only for its own offer [red if: a later visit, or another offer, starts an accept]', () => {
    holdIntent('a', 'accept');
    expect(claimIntent('b')).toBeNull();
    expect(claimIntent('a')).toBeNull();
    holdIntent('a', 'decline');
    expect(claimIntent('a')).toBe('decline');
    expect(claimIntent('a')).toBeNull();
  });
});
