import { describe, expect, it } from 'vitest';
import type { MyOffer } from './offer';
import { severalCopy, waitingCopy } from './waiting';

const invite: MyOffer = { id: 'o1', entityId: 'e1', entityName: 'Family Trust', inviterName: 'Rich Mosko', role: 'viewer', currentRole: null, expiresAt: '2026-12-07T12:00:00.000Z', waiting: true };
const offer: MyOffer = { ...invite, role: 'manager', currentRole: 'viewer' };

describe('the waiting page', () => {
  it('names one accepted invitation or offer', () => {
    expect(waitingCopy(invite).title).toBe('You accepted Rich Mosko’s invitation to Family Trust');
    // POLY-177 R2 (was: the role-offer words): a role offer never reaches this page, so it reads in the invitation's words.
    expect(waitingCopy(offer)).toEqual({ ...waitingCopy({ ...offer, role: 'manager' }), title: 'You accepted Rich Mosko’s invitation to Family Trust' });
    expect(waitingCopy(offer).title).toBe('You accepted Rich Mosko’s invitation to Family Trust');
    expect(waitingCopy(invite)).toEqual({
      title: 'You accepted Rich Mosko’s invitation to Family Trust',
      subtitle: 'Set up multi-factor authentication to open it as a viewer. It’s a quick check that it’s really you each time you sign in, usually Face ID or your fingerprint.',
      after: 'As soon as it’s done, Family Trust appears.',
      foot: 'Until then you see only your own account. This page comes back each time you sign in while the invitation waits.',
    });
    expect(waitingCopy(offer).subtitle).not.toContain('You stay a viewer');
  });
  it('counts several, and promises only your own account when all are invitations', () => {
    expect(severalCopy([invite, invite]).title).toBe('You accepted 2 invitations');
    expect(severalCopy([invite, invite]).foot).toBe('Until then you see only your own account. This page comes back each time you sign in while they wait.');
    // POLY-177 R2 (was: a role offer in the mix dropped the first sentence): any mix counts as invitations.
    expect(severalCopy([invite, offer]).foot).toBe('Until then you see only your own account. This page comes back each time you sign in while they wait.');
  });
});
