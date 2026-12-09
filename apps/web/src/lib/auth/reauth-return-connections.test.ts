// POLY-194: the Connections page's two return keys, `connect` and `unlink`, on the same closed list: the page and the entity's uuid, no action, no
// provider, no account. A fixed path is written in returnPath. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { RETURN_ITEM, rememberReturn, returnPath, takeReturn, type PendingReturn } from './reauth-return';

const ME = 'user-1';
const NOW = 1_800_000_000_000;
const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const store = (raw?: string) => {
  const m = new Map<string, string>(raw === undefined ? [] : [[RETURN_ITEM, raw]]);
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe.each(['connect', 'unlink'] as const)('the %s return', (key) => {
  it('stores the key, the entity id, the user and the time alone [red if: a provider, an account or a path rides along]', () => {
    const s = store();
    rememberReturn({ key, entity: ID, provider: 'fake-persona-1', path: '/evil' } as unknown as PendingReturn, ME, NOW, s);
    expect(JSON.parse(s.m.get(RETURN_ITEM)!)).toEqual({ key, entity: ID, user: ME, at: NOW });
  });
  it('an action stores nothing [red if: an action is carried]', () => {
    const s = store();
    rememberReturn({ key, entity: ID, action: 'unlink' } as unknown as PendingReturn, ME, NOW, s);
    expect(s.m.size).toBe(0);
  });
  it('is taken once, for the same account, and goes to the Connections page [red if: the path is not fixed or the item survives reading]', () => {
    const s = store();
    rememberReturn({ key, entity: ID.toUpperCase() }, ME, NOW, s);
    expect(takeReturn(ME, NOW + 1000, s)).toEqual({ key, entity: ID });
    expect(takeReturn(ME, NOW + 1000, s)).toBeNull();
    expect(returnPath({ key, entity: ID })).toBe(`/custodial-accounts/connections?entity=${ID}`);
  });
  it('a malformed entity stores nothing [red if: the uuid is not checked]', () => {
    const s = store();
    rememberReturn({ key, entity: '../x' }, ME, NOW, s);
    expect(s.m.size).toBe(0);
  });
});
