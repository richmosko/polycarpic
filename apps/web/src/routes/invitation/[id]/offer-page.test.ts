// POLY-174 R4: the signed-in invitation page's words and what each answer does (wording.md §3).
import { describe, expect, it, vi } from 'vitest';
import type { MyOffer } from '../../../lib/notifications/offer';
import { accept, decline, declineCopy, declinedCopy, offerCopy, setUpCopy, stepUpAction } from './offer-page';

const invite: MyOffer = { id: 'o1', entityId: 'e1', entityName: 'Family Trust', inviterName: 'Rich Mosko', role: 'viewer', currentRole: null, expiresAt: '2026-12-07T12:00:00.000Z', waiting: false };
const offer: MyOffer = { ...invite, role: 'manager', currentRole: 'viewer' };
const ENTITY = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const answering = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => new Response(body === null ? null : JSON.stringify(body), { status }));

describe('the offer’s words', () => {
  it('words an invitation and a role offer apart', () => {
    expect(offerCopy(invite)).toEqual({ title: 'Rich Mosko invited you to Family Trust', subtitle: 'Accept to see Family Trust in Polycarpic. You decide; nothing is shared until you accept.', returned: 'Accept to finish joining Family Trust.' });
    expect(offerCopy(offer)).toEqual({ title: 'Rich Mosko offered you the manager role on Family Trust', subtitle: 'You’re a viewer of Family Trust now. Accept to become a manager.', returned: 'Accept to finish becoming a manager of Family Trust.' });
    expect(offerCopy({ ...offer, role: 'owner' }).subtitle).toBe('You’re a viewer of Family Trust now. Accept to become an owner.');
  });
  it('titles Confirm it’s you with the action', () => {
    expect(stepUpAction(offer)).toBe('Accepting the manager role on Family Trust');
  });
  it('words set-up for each kind', () => {
    expect(setUpCopy(invite)).toEqual({ subtitle: 'You accepted Rich Mosko’s invitation. Set this up to open Family Trust.', passwordNote: 'Next we email you a code, then you choose a passkey or an authenticator app. If you stop here, the invitation waits for you; you’re never added without this.' });
    expect(setUpCopy(offer)).toEqual({ subtitle: 'You accepted Rich Mosko’s offer of the manager role. Set this up to become a manager of Family Trust.', passwordNote: 'Next we email you a code, then you choose a passkey or an authenticator app. If you stop here, the offer waits for you; you stay a viewer until this is done.' });
  });
  it('words Decline and what follows it', () => {
    expect(declineCopy(invite)).toBe('Decline Rich Mosko’s invitation to Family Trust?');
    expect(declineCopy(offer)).toBe('Decline the manager role on Family Trust?');
    expect(declinedCopy(invite)).toEqual({ line: 'Nothing from Family Trust was shared with you. Rich Mosko will see that you declined.', button: 'Go to your dashboard', href: '/dashboard' });
    expect(declinedCopy(offer)).toEqual({ line: 'You’re still a viewer of Family Trust. Rich Mosko will see that you declined.', button: 'Open Family Trust', href: '/dashboard?entity=e1' });
  });
});

describe('accept and decline', () => {
  it('posts an empty body to the offer’s own route', async () => {
    const f = answering(200, { result: 'setup', entityId: ENTITY });
    await accept('o1', false, f);
    expect(f).toHaveBeenCalledWith('/api/v1/me/offers/o1/accept', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  });
  it('reads each result', async () => {
    for (const result of ['joined', 'raised', 'no_change', 'setup'] as const) expect(await accept('o1', false, answering(200, { result, entityId: ENTITY }))).toEqual({ kind: result, entityId: ENTITY });
  });
  it('asks for the check only on the server’s word, and once [red if: the page decides a check has passed]', async () => {
    expect(await accept('o1', false, answering(403, { code: 'step_up_required' }))).toEqual({ kind: 'step-up' });
    expect(await accept('o1', true, answering(403, { code: 'step_up_required' }))).toEqual({ kind: 'failed' });
  });
  it('reads a gone offer, the limit, a lapsed session and a fault', async () => {
    expect(await accept('o1', true, answering(404, { code: 'not_found' }))).toEqual({ kind: 'unavailable' });
    expect(await accept('o1', false, answering(429, { code: 'too_many' }))).toEqual({ kind: 'too-many' });
    expect(await accept('o1', false, answering(401, null))).toEqual({ kind: 'sign-in' });
    expect(await accept('o1', false, answering(200, { result: 'owned', entityId: ENTITY }))).toEqual({ kind: 'failed' });
    expect(await accept('o1', false, answering(200, { result: 'joined', entityId: '//x' }))).toEqual({ kind: 'failed' });
    expect(await accept('o1', false, answering(500, null))).toEqual({ kind: 'failed' });
  });
  it('declines on a 204', async () => {
    expect(await decline('o1', answering(204, null))).toEqual({ kind: 'declined' });
    expect(await decline('o1', answering(404, { code: 'not_found' }))).toEqual({ kind: 'unavailable' });
    expect(await decline('o1', answering(429, { code: 'too_many' }))).toEqual({ kind: 'too-many' });
  });
});
