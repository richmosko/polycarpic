import { describe, expect, it } from 'vitest';
import { claimIntent, holdIntent, inviter, type MyOffer } from './offer';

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

describe('the inviter', () => {
  it('is Someone when the stripped name is empty [red if: a sentence starts with nothing]', () => {
    expect(inviter({ inviterName: '' } as MyOffer)).toBe('Someone');
    expect(inviter({ inviterName: 'Rich Mosko' } as MyOffer)).toBe('Rich Mosko');
  });
});
