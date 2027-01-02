// A page's data wins over the layout's under the same key, so the switcher's list must have a key no page uses (found on /entities,
// where the page's own `entities` replaced it and your own Person lost its "(Person)").
import { describe, expect, it, vi } from 'vitest';

const mine = { id: 'e1', name: 'Mosko', ownPerson: true, type: null };
vi.mock('@poly/auth/web', () => ({
  myShell: async () => ({ entities: [mine], members: [] }),
  listMyEntities: async () => [mine],
  myEntityMembers: async () => [],
  myEntityInvitations: async () => [],
  listMyOffers: async () => [],
  countMyUnreadNotices: async () => 0,
  mySecondStep: async () => ({ secondStep: { secondStepAt: null, step: 'password', hasPassword: true, resetCodeNeeded: false, totpAddedAt: null, passkeys: [] }, recentAuthOk: false }),
  CREATABLE_TYPES: ['person'],
  TAX_BY_TYPE: { person: ['individual'] },
}));

const { load: layoutLoad } = await import('../../routes/+layout.server');
const { load: pageLoad } = await import('../../routes/entities/+page.server');
const event = { url: new URL('http://x/entities'), cookies: { get: () => undefined }, locals: { handle: 'h', session: { user: { id: 'u', name: 'Mosko', image: null }, expiresAt: 'x' } } };
const run = (load: unknown) => (load as (e: unknown) => Promise<Record<string, unknown>>)(event);

describe('the switcher list on /entities', () => {
  it('survives the merge with the page data, your own Person marked  [red if: the page data replaces it]', async () => {
    const merged = { ...(await run(layoutLoad)), ...(await run(pageLoad)) };
    expect(merged.switcher).toEqual([{ id: 'e1', name: 'Mosko (Person)', type: null }]);
    expect(merged.current, 'no page of the entities screen replaces the current entity').toBe('e1');
  });
});
