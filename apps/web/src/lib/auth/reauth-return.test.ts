import { describe, expect, it } from 'vitest';
import { RETURN_ITEM, RETURN_LIFE_MS, claimReturn, forgetReturn, holdReturn, rememberReturn, returnPath, returnWaiting, takeReturn, type PendingReturn } from './reauth-return';

const ENTITY = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const MEMBER = '1c8d2e63-7b1f-4d5c-8e66-2a3b4c5d6e7f';
const INVITE = '2d9e3f74-8c2a-4e6d-9f77-3b4c5d6e7f80';
const ME = 'user-1';
const NOW = 1_800_000_000_000;

const store = (raw?: string) => {
  const m = new Map<string, string>(raw === undefined ? [] : [[RETURN_ITEM, raw]]);
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const item = (over: Record<string, unknown>) => store(JSON.stringify({ key: 'invitation', action: 'accept', invitation: INVITE, user: ME, at: NOW, ...over }));

const lower: PendingReturn = { key: 'entities', action: 'lower', entity: ENTITY, member: MEMBER, role: 'viewer' };
const remove: PendingReturn = { key: 'entities', action: 'remove', entity: ENTITY, member: MEMBER };
const accept: PendingReturn = { key: 'invitation', action: 'accept', invitation: INVITE };
const setUp: PendingReturn = { key: 'second-step' };
const send: PendingReturn = { key: 'entities' };

describe('the provider-only return (SC C5, R8 item 14)', () => {
  it('keeps each of the five forms and takes it back [red if: a field is dropped]', () => {
    for (const p of [lower, remove, accept, setUp, send]) {
      const s = store();
      rememberReturn(p, ME, NOW, s);
      expect(takeReturn(ME, NOW + 1000, s), p.key).toEqual(p);
    }
  });
  it('stores the listed fields and nothing else [red if: a name, address or path rides along]', () => {
    const s = store();
    rememberReturn({ ...lower, name: 'Jo Lee', path: '/evil' } as PendingReturn, ME, NOW, s);
    expect(JSON.parse(s.m.get(RETURN_ITEM)!)).toEqual({ ...lower, user: ME, at: NOW });
  });
  it('goes to a fixed page for each key [red if: the path comes from the item]', () => {
    expect(returnPath(lower)).toBe('/entities');
    expect(returnPath(remove)).toBe('/entities');
    expect(returnPath(accept)).toBe(`/invitation/${INVITE}`);
    expect(returnPath(setUp)).toBe('/settings/second-step?setup=1');
  });
  it('is read once: cleared on read, usable or not [red if: the item survives]', () => {
    for (const s of [item({}), item({ user: 'other' }), item({ key: 'nope' }), store('{not json')]) {
      takeReturn(ME, NOW, s);
      expect(s.m.has(RETURN_ITEM)).toBe(false);
      expect(takeReturn(ME, NOW, s)).toBeNull();
    }
  });
  it('keeps a send as the page alone, and drops a send item that carries anything more (ruling A2) [red if: an address, a role or an id rides along]', () => {
    const s = store();
    rememberReturn({ key: 'entities' }, ME, NOW, s);
    expect(JSON.parse(s.m.get(RETURN_ITEM)!)).toEqual({ key: 'entities', user: ME, at: NOW });
    expect(returnPath(send)).toBe('/entities');
    for (const over of [{ action: 'invite' }, { email: 'a@example.com' }, { role: 'viewer' }, { entity: ENTITY }, { member: MEMBER }])
      expect(takeReturn(ME, NOW, store(JSON.stringify({ key: 'entities', user: ME, at: NOW, ...over }))), JSON.stringify(over)).toBeNull();
  });
  it('drops another account’s item [red if: the user id is not compared]', () => {
    expect(takeReturn('user-2', NOW, item({}))).toBeNull();
  });
  it('drops an item older than 10 minutes, or dated ahead [red if: the age is not checked]', () => {
    expect(RETURN_LIFE_MS).toBe(600_000);
    expect(takeReturn(ME, NOW + RETURN_LIFE_MS, item({}))).toEqual(accept);
    expect(takeReturn(ME, NOW + RETURN_LIFE_MS + 1, item({}))).toBeNull();
    expect(takeReturn(ME, NOW - 1, item({}))).toBeNull();
    for (const at of ['1', null, undefined]) expect(takeReturn(ME, NOW, item({ at })), String(at)).toBeNull();
  });
  it('drops an unknown key, a path, an unknown action or a mismatched one [red if: the lists are open]', () => {
    for (const over of [{ key: 'settings' }, { key: '/invitation' }, { key: 'https://evil.example' }, { key: '__proto__' }, { action: 'delete' }, { action: 'remove' }, { key: 'entities' }, { key: 'second-step' }])
      expect(takeReturn(ME, NOW, item(over)), JSON.stringify(over)).toBeNull();
  });
  it('drops a target that is not a uuid [red if: an id can carry a path]', () => {
    for (const invitation of ['abc', '../admin', `${INVITE}/x`, `${INVITE}?a=1`, `${INVITE}\n`, 7, null]) expect(takeReturn(ME, NOW, item({ invitation })), String(invitation)).toBeNull();
    for (const bad of [{ entity: 'x' }, { member: 'x' }])
      expect(takeReturn(ME, NOW, store(JSON.stringify({ ...remove, ...bad, user: ME, at: NOW })))).toBeNull();
  });
  it('drops a lower with a role outside viewer and manager [red if: any role is taken]', () => {
    for (const role of ['owner', 'admin', undefined]) expect(takeReturn(ME, NOW, store(JSON.stringify({ ...lower, role, user: ME, at: NOW }))), String(role)).toBeNull();
  });
  it('drops an item with a field that is not on the list [red if: extras are tolerated]', () => {
    expect(takeReturn(ME, NOW, item({ next: '/evil' }))).toBeNull();
  });
  it('with no item, or anything that is not an object, goes nowhere [red if: the parse throws]', () => {
    for (const raw of [undefined, '', 'null', '1', '"entities"', '[]']) expect(takeReturn(ME, NOW, store(raw)), String(raw)).toBeNull();
  });
  it('says whether one is waiting without taking it (Sign in’s note) [red if: the peek clears]', () => {
    const s = item({});
    expect(returnWaiting(NOW, s)).toBe(true);
    expect(s.m.has(RETURN_ITEM)).toBe(true);
    expect(returnWaiting(NOW + RETURN_LIFE_MS + 1, s)).toBe(false);
    expect(returnWaiting(NOW, store())).toBe(false);
  });
  it('forgets it when the sign-out does not happen [red if: a stale item stays]', () => {
    const s = item({});
    forgetReturn(s);
    expect(s.m.has(RETURN_ITEM)).toBe(false);
  });
  it('survives storage that refuses [red if: Sign in again breaks in a private window]', () => {
    const no = () => {
      throw new Error('refused');
    };
    const s = { getItem: no, setItem: no, removeItem: no };
    expect(() => rememberReturn(accept, ME, NOW, s)).not.toThrow();
    expect(takeReturn(ME, NOW, s)).toBeNull();
    expect(returnWaiting(NOW, s)).toBe(false);
  });
  it('is handed to the page once, and only to the page its key names [red if: another page can claim it]', () => {
    holdReturn(accept);
    expect(claimReturn('entities')).toBeNull();
    expect(claimReturn('invitation')).toEqual(accept);
    expect(claimReturn('invitation')).toBeNull();
  });
});
