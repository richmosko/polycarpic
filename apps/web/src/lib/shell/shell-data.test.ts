// POLY-133 R1 + Addendum 1 (S4, S5, S11, S13, S16): the one resolver of the current entity, the cluster and the carrier.
import { describe, expect, it } from 'vitest';
import { clusterOf, ENTITY_HINT, readEntityHint, resolveEntity, withEntity } from './shell-data';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const FOREIGN = '33333333-3333-4333-8333-333333333333';
const HEX = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const list = [{ id: A }, { id: B }, { id: HEX }];

const member = (entityId: string, name: string, me = false) => ({ entityId, userId: `u-${name}`, name, role: 'owner' as const, founder: false, me });

describe('ENTITY_HINT', () => {
  it('is the cookie name the ruling fixes', () => expect(ENTITY_HINT).toBe('poly-entity'));
});

describe('readEntityHint (S4, S7)', () => {
  it('returns the list id for a well-formed id of the users own entity', () => expect(readEntityHint(B, list)).toBe(B));
  it.each([
    ['undefined', undefined],
    ['empty', ''],
    ['garbage', 'not-a-uuid'],
    ['4 KB value', 'a'.repeat(4096)],
    ['script payload', '<script>alert(1)</script>'],
    ['quote payload', `"><x onerror='1'>`],
    ['a well-formed id of an entity the user holds no role on (or a purged one)', FOREIGN],
    ['an uppercase id of the users own entity', HEX.toUpperCase()],
    ['an id with trailing text', `${A}x`],
    ['an id with a newline', `${A}\n`],
  ])('ignores %s  [red if: the value is used]', (_n, raw) => expect(readEntityHint(raw as string | undefined, list)).toBeNull());
  it('ignores any value for an empty list', () => expect(readEntityHint(A, [])).toBeNull());
});

describe('resolveEntity (R1, S5, S11)', () => {
  it('prefers the id asked for, then the hint, then the first (own Person)', () => {
    expect(resolveEntity(list, B, A)).toBe(B);
    expect(resolveEntity(list, null, B)).toBe(B);
    expect(resolveEntity(list, null, null)).toBe(A);
  });
  it('never returns an id that is not a list entry  [red if: a foreign or hostile id comes back]', () => {
    expect(resolveEntity(list, FOREIGN, null)).toBe(A);
    expect(resolveEntity(list, '"><x>', FOREIGN)).toBe(A);
    expect(resolveEntity(list, FOREIGN, B)).toBe(B);
  });
  it('is null for no entities', () => expect(resolveEntity([], A, B)).toBeNull());
});

describe('clusterOf (R1, S13, S14)', () => {
  it('gives a viewer one initial and a count of 1', () => {
    expect(clusterOf([member(A, 'viewer', true)], A)).toEqual({ initials: ['V'], count: 1 });
  });
  it('gives an owner of two both initials, own first', () => {
    expect(clusterOf([member(A, 'bea'), member(A, 'ann', true)], A)).toEqual({ initials: ['A', 'B'], count: 2 });
  });
  it('gives an owner of five three initials and a count of 5  [red if: the count is capped at 3]', () => {
    const rows = ['d', 'e', 'a', 'b', 'c'].map((n) => member(A, n, n === 'c'));
    expect(clusterOf(rows, A)).toEqual({ initials: ['C', 'D', 'E'], count: 5 });
  });
  it('counts only the rows of the entity asked for  [red if: another entity rows are counted]', () => {
    const rows = [member(A, 'ann', true), member(B, 'bea'), member(B, 'cy')];
    expect(clusterOf(rows, A)).toEqual({ initials: ['A'], count: 1 });
  });
  it('carries nothing but initials and a count (S14)', () => {
    expect(Object.keys(clusterOf([member(A, 'ann', true)], A) ?? {}).sort()).toEqual(['count', 'initials']);
  });
  it('is null for no current entity', () => expect(clusterOf([member(A, 'ann', true)], null)).toBeNull());
});

describe('withEntity (R1, S10, S16)', () => {
  it('adds the entity to a path, encoded', () => {
    expect(withEntity('/transactions', A)).toBe(`/transactions?entity=${A}`);
    expect(withEntity('/transactions', 'a&b')).toBe('/transactions?entity=a%26b');
  });
  it('returns the path unchanged for no entity', () => expect(withEntity('/transactions', null)).toBe('/transactions'));
  it.each([
    ['empty', ''],
    ['relative', 'transactions'],
    ['protocol-relative', '//evil.example'],
    ['backslash', '/\\evil.example'],
  ])('replaces a %s path with /dashboard  [red if: it can leave the origin]', (_n, path) => {
    expect(withEntity(path, A).startsWith('/dashboard?')).toBe(true);
  });
  it('keeps a single-slash path', () => expect(withEntity('/transactions', A).startsWith('/transactions?')).toBe(true));
});
