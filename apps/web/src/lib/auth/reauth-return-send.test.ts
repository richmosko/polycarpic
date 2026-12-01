// POLY-174 ruling addendum A2: the return after "Sign in again" from a send (invite, offer, resend, re-invite, offer again) is the page
// only. The tab keeps {key: 'entities', user, at} and no action, address, role or id; it is taken back on the same terms as the other
// items (SC C5.2). The line shown on arrival is pinned by the e2e spec. Titles end [red if: ...].
import { describe, expect, it } from 'vitest';
import { RETURN_ITEM, RETURN_LIFE_MS, claimReturn, holdReturn, rememberReturn, returnPath, takeReturn, type PendingReturn } from './reauth-return';

const ME = 'user-1';
const NOW = 1_800_000_000_000;
const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const store = (raw?: string) => {
  const m = new Map<string, string>(raw === undefined ? [] : [[RETURN_ITEM, raw]]);
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const item = (over: Record<string, unknown> = {}) => store(JSON.stringify({ key: 'entities', user: ME, at: NOW, ...over }));
const page = { key: 'entities' } as PendingReturn;

describe('A2: the send actions return to the page and carry nothing', () => {
  it('stores the key, the user and the time alone, whatever else is handed in [red if: an action, address, role or id is stored]', () => {
    const s = store();
    rememberReturn({ key: 'entities', email: 'ana@example.com', name: 'Jo Lee' } as unknown as PendingReturn, ME, NOW, s);
    expect(JSON.parse(s.m.get(RETURN_ITEM)!)).toEqual({ key: 'entities', user: ME, at: NOW });
  });

  it('a valid item is taken once and goes to /entities [red if: a page-only item is dropped, or kept after reading]', () => {
    const s = item();
    expect(takeReturn(ME, NOW + 1000, s)).toEqual(page);
    expect(s.m.has(RETURN_ITEM)).toBe(false);
    expect(takeReturn(ME, NOW + 1000, s)).toBeNull();
    expect(returnPath(page)).toBe('/entities');
    holdReturn(page);
    expect(claimReturn('entities')).toEqual(page);
    expect(claimReturn('entities')).toBeNull();
  });

  it('a send item with an action, an address, a role or an id is dropped whole [red if: the extras are ignored and the rest is honoured]', () => {
    for (const over of [{ action: 'invite' }, { action: 'offer' }, { action: 'resend' }, { email: 'ana@example.com' }, { role: 'viewer' }, { entity: ID }, { member: ID }, { invitation: ID }, { entity: ID, member: ID }]) {
      expect(takeReturn(ME, NOW, item(over)), JSON.stringify(over)).toBeNull();
    }
  });

  it('an unknown key or a path with nothing else beside it is dropped, so it cannot pass as the page-only form [red if: any key without an action goes to /entities]', () => {
    for (const key of ['settings', 'invitation', '/entities', '/invitation', 'https://evil.example', '__proto__', '', 7, null]) {
      expect(takeReturn(ME, NOW, item({ key })), String(key)).toBeNull();
    }
    expect(takeReturn(ME, NOW, item())).toEqual(page);
  });

  it('another account and an item older than 10 minutes go nowhere [red if: the page-only form skips the user or age check]', () => {
    expect(takeReturn('user-2', NOW, item())).toBeNull();
    expect(takeReturn(ME, NOW + RETURN_LIFE_MS + 1, item())).toBeNull();
    expect(takeReturn(ME, NOW + RETURN_LIFE_MS, item())).toEqual(page);
  });
});
