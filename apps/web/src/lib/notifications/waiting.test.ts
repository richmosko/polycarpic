import { describe, expect, it } from 'vitest';
import type { MyOffer } from './offer';
import { severalCopy, waitingCopy } from './waiting';

const invite: MyOffer = { id: 'o1', entityId: 'e1', entityName: 'Family Trust', inviterName: 'Rich Mosko', role: 'viewer', currentRole: null, expiresAt: '2026-12-07T12:00:00.000Z', waiting: true };
const offer: MyOffer = { ...invite, role: 'manager', currentRole: 'viewer' };

describe('the waiting page', () => {
  it('names one accepted invitation or offer', () => {
    expect(waitingCopy(invite).title).toBe('You accepted Rich Mosko’s invitation to Family Trust');
    expect(waitingCopy(offer).title).toBe('You accepted the manager role on Family Trust');
    expect(waitingCopy(offer).subtitle.startsWith('Set up multi-factor authentication to start as a manager. You stay a viewer until it’s done.')).toBe(true);
  });
  it('counts several, and promises only your own account when all are invitations', () => {
    expect(severalCopy([invite, invite]).title).toBe('You accepted 2 invitations');
    expect(severalCopy([invite, invite]).foot).toBe('Until then you see only your own account. This page comes back each time you sign in while they wait.');
    expect(severalCopy([invite, offer]).foot).toBe('This page comes back each time you sign in while they wait.');
  });
});
