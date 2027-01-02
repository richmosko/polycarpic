// POLY-128 R4: the root layout's session projection carries no token (ARCH §3.1c).
// POLY-133 R3 (S8, S12, S13, S14, S15): the layout's keys are exactly session, switcher, current, cluster, locked (POLY-166), unread (POLY-193: a count); a held user gets none of the last four.
// `@poly/auth/web` is replaced here (the real read is shown in tests/db and the e2e); the load and shell-data are real.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const FOREIGN = '33333333-3333-4333-8333-333333333333';
const calls: string[] = [];
const summary = (id: string, name: string, ownPerson = false) => ({
  id, name, type: ownPerson ? null : 'trust', taxClassification: 'x', role: 'owner', founder: false, ownPerson, ownerCount: 1,
});
const member = (entityId: string, name: string, me = false) => ({ entityId, userId: `uid-${name}`, name: `${name} Full`, role: 'owner', founder: false, me });
let shell = { entities: [summary(A, 'Ada', true), summary(B, 'Trust B')], members: [member(A, 'Ada', true), member(B, 'Bea'), member(B, 'Cy', true), member(B, 'Dee'), member(B, 'Eli')] };
vi.mock('@poly/auth/web', async (orig) => ({
  ...((await orig()) as object),
  myShell: async () => { calls.push('myShell'); return shell; },
  countMyUnreadNotices: async () => { calls.push('countMyUnreadNotices'); return 3; },
  // Everything the real read returns that must not reach a page (POLY-166 Addendum 2).
  mySecondStep: async () => {
    calls.push('mySecondStep');
    return {
      secondStep: {
        step: 'email_code', hasPassword: false, resetCodeNeeded: true, email: 'a@b.c', invitationsWaiting: 2, secondStepAt: null,
        totpAddedAt: null, passkeys: [{ id: 'pk-1', name: 'Laptop', createdAt: '2030-01-01T00:00:00Z' }], needsAMethod: true, codesPaused: false,
        enrolment: { challengeExpiresAt: '2030-01-01T00:00:00Z', resendAvailableAt: null, grantExpiresAt: null },
      },
      recentAuthOk: true,
    };
  },
  listMyEntities: async () => { calls.push('listMyEntities'); return shell.entities; },
  myEntityMembers: async () => { calls.push('myEntityMembers'); return shell.members; },
}));

import { load } from './+layout.server.ts';

type Ev = { locals: unknown; url?: URL; cookies?: { get(n: string): string | undefined } };
const run = async (e: Ev) =>
  (await (load as (e: unknown) => unknown)({ url: new URL('http://x/dashboard'), cookies: { get: () => undefined }, ...e })) as Record<string, unknown>;
const session = { user: { id: 'u1', name: 'Ada', image: null, email: 'a@b.c' }, expiresAt: '2030-01-01T00:00:00Z', token: 'secret', id: 'sess' };
const signedIn = { session, handle: 'h'.repeat(43), lockedCount: 0 };

beforeEach(() => { calls.length = 0; });

describe('root +layout.server load', () => {
  it('returns exactly { session: null } with no session  [red if: extra keys or undefined]', async () => {
    expect(await run({ locals: {} })).toEqual({ session: null });
    expect(Object.keys(await run({ locals: {} }))).toEqual(['session']);
    expect(calls).toEqual([]);
  });
  it('projects only user{id,name,image} and expiresAt  [red if: a token, cookie, email or other field leaks]', async () => {
    const out = await run({ locals: { session } });
    expect(Object.keys(out)).toEqual(['session']);
    expect(Object.keys(out.session as object).sort()).toEqual(['expiresAt', 'user']);
    expect(Object.keys((out.session as { user: object }).user).sort()).toEqual(['id', 'image', 'name']);
    expect(JSON.stringify(out)).not.toMatch(/secret|a@b\.c|sess"/);
  });
  it('a signed-in user gets exactly session, switcher, current, cluster, locked  [red if: a key is added or missing]', async () => {
    const out = await run({ locals: signedIn });
    expect(Object.keys(out).sort()).toEqual(['cluster', 'current', 'locked', 'session', 'switcher', 'unread']);
  });
  it('POLY-166: locked is locals.lockedCount, beside a switcher the layout does not filter  [red if: the count is dropped or computed from the list]', async () => {
    const out = await run({ locals: { ...signedIn, lockedCount: 4 } });
    expect(Object.keys(out).sort()).toEqual(['cluster', 'current', 'locked', 'session', 'setUp', 'switcher', 'unread']);
    expect(out.locked).toBe(4);
    expect((out.switcher as unknown[]).length).toBe(2);
  });
  it('the switcher carries only id, name, type and the callers own role per entity (A3.1)  [red if: a count, tax field or another member leaks]', async () => {
    const out = await run({ locals: signedIn });
    expect(out.switcher).toEqual([
      { id: A, name: 'Ada (Person)', type: null, role: 'owner' },
      { id: B, name: 'Trust B', type: 'trust', role: 'owner' },
    ]);
  });
  it('reads once, through myShell  [red if: it reads the list and the members separately]', async () => {
    await run({ locals: signedIn });
    // POLY-193: and the unread count, its own read (a number, no row).
    expect(calls).toEqual(['myShell', 'countMyUnreadNotices']);
  });
  it('current defaults to the first entity, the own Person', async () => expect((await run({ locals: signedIn })).current).toBe(A));
  it('current follows ?entity= when it is one of the users  [red if: the address is ignored]', async () => {
    const out = await run({ locals: signedIn, url: new URL(`http://x/transactions?entity=${B}`) });
    expect(out.current).toBe(B);
  });
  it('current follows the hint cookie when there is no ?entity=, and ?entity= wins over it', async () => {
    const cookies = { get: (n: string) => (n === 'poly-entity' ? B : undefined) };
    expect((await run({ locals: signedIn, cookies })).current).toBe(B);
    expect((await run({ locals: signedIn, cookies, url: new URL(`http://x/d?entity=${A}`) })).current).toBe(A);
  });
  it.each([
    ['a foreign id in ?entity=', `?entity=${FOREIGN}`, undefined],
    ['a hostile ?entity=', `?entity=${encodeURIComponent('"><x onerror=1>')}`, undefined],
    ['a foreign id in the hint', '', FOREIGN],
    ['a hostile hint', '', '<script>1</script>'],
  ])('%s falls back to the own Person and is in no byte of the page data (S11, S12)  [red if: it is named or echoed]', async (_n, q, hint) => {
    const out = await run({ locals: signedIn, url: new URL(`http://x/d${q}`), cookies: { get: () => hint } });
    expect(out.current).toBe(A);
    const json = JSON.stringify(out);
    if (q) expect(json).not.toContain('onerror');
    if (hint) expect(json).not.toContain(hint);
    expect(json).not.toContain(FOREIGN);
  });
  it('the cluster holds initials and a count for the current entity only, no ids or names (S14)  [red if: a member row leaks]', async () => {
    const own = (await run({ locals: signedIn })).cluster;
    expect(own).toEqual({ initials: ['A'], count: 1 });
    const trust = (await run({ locals: signedIn, url: new URL(`http://x/d?entity=${B}`) })).cluster;
    expect(trust).toEqual({ initials: ['C', 'B', 'D'], count: 4 });
    for (const c of [own, trust]) {
      expect(Object.keys(c as object).sort()).toEqual(['count', 'initials']);
      expect(JSON.stringify(c)).not.toMatch(/uid-|Full|Bea|Cy|Dee|Eli/);
    }
  });
  it('the whole page data holds no user id but the sessions own, and no member name', async () => {
    const json = JSON.stringify(await run({ locals: signedIn, url: new URL(`http://x/d?entity=${B}`) }));
    expect(json).not.toMatch(/uid-|Full/);
  });
  it('a user with no entity gets an empty switcher, current null and cluster null', async () => {
    shell = { entities: [], members: [] };
    const out = await run({ locals: signedIn });
    expect(out).toMatchObject({ switcher: [], current: null, cluster: null });
    shell = { entities: [summary(A, 'Ada', true), summary(B, 'Trust B')], members: [member(A, 'Ada', true), member(B, 'Bea'), member(B, 'Cy', true), member(B, 'Dee'), member(B, 'Eli')] };
  });
  it('a held user gets session only: no read, no switcher, current or cluster (S8, S15)  [red if: entity data is loaded before the gate]', async () => {
    const out = await run({ locals: { ...signedIn, secondStepRequired: true }, cookies: { get: () => A } });
    expect(Object.keys(out)).toEqual(['session']);
    expect(calls).toEqual([]);
  });
});

// POLY-166 Addendum 2: what the set-up dialog starts from, exactly two fields, only while something is locked and the user is not held.
describe('the layout’s set-up start', () => {
  it('locked: exactly resume and hasPassword  [red if: another field of the second-step state reaches the page]', async () => {
    const out = await run({ locals: { ...signedIn, lockedCount: 2 } });
    expect(out.setUp).toStrictEqual({ resume: 'email_code', hasPassword: false });
    expect(JSON.stringify(out)).not.toMatch(/a@b\.c|pk-1|Laptop|resetCodeNeeded|invitationsWaiting|recentAuthOk/);
    expect(calls.filter((c) => c === 'mySecondStep')).toHaveLength(1);
  });
  it('nothing locked: locked is 0, no setUp key and no read  [red if: the state is read or sent for a user with nothing locked]', async () => {
    for (const locals of [signedIn, { session, handle: signedIn.handle }]) {
      const out = await run({ locals });
      expect(out.locked).toBe(0);
      expect(out).not.toHaveProperty('setUp');
    }
    expect(calls).not.toContain('mySecondStep');
  });
  it('held with a count: neither, and no read  [red if: a held user’s page carries the state]', async () => {
    const out = await run({ locals: { ...signedIn, secondStepRequired: true, lockedCount: 2 } });
    expect(Object.keys(out)).toEqual(['session']);
    expect(calls).toEqual([]);
  });
});
