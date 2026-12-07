// POLY-166 (seceng's conditions on the seam): while entities are locked the layout also sends what the set-up dialog starts from, exactly
// {resume, hasPassword}, read by its own call. Nothing of it is sent, or read, for a held user or with nothing locked.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
vi.mock('@poly/auth/web', async (orig) => ({
  ...((await orig()) as object),
  myShell: async () => ({ entities: [], members: [] }),
  // Everything the real read returns that must not reach a page.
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
}));

import { load } from './+layout.server.ts';

const session = { user: { id: 'u1', name: 'Ada', image: null }, expiresAt: '2030-01-01T00:00:00Z' };
const run = async (locals: Record<string, unknown>) =>
  (await (load as (e: unknown) => unknown)({ locals: { session, handle: 'h'.repeat(43), ...locals }, url: new URL('http://x/dashboard'), cookies: { get: () => undefined } })) as Record<string, unknown>;

beforeEach(() => {
  calls.length = 0;
});

describe('the layout’s set-up start', () => {
  it('locked: the count, and exactly resume and hasPassword  [red if: another field of the second-step state reaches the page]', async () => {
    const out = await run({ lockedCount: 2 });
    expect(out.locked).toBe(2);
    expect(out.setUp).toStrictEqual({ resume: 'email_code', hasPassword: false });
    expect(JSON.stringify(out)).not.toMatch(/a@b\.c|pk-1|Laptop|resetCodeNeeded|invitationsWaiting|recentAuthOk/);
    expect(calls).toEqual(['mySecondStep']);
  });
  it('nothing locked: locked is 0, no setUp and no read  [red if: the state is read or sent for a user with nothing locked]', async () => {
    for (const locals of [{ lockedCount: 0 }, {}]) {
      const out = await run(locals);
      expect(out.locked).toBe(0);
      expect(out).not.toHaveProperty('setUp');
    }
    expect(calls).toEqual([]);
  });
  it('held: neither, and no read  [red if: a held user’s page carries the state]', async () => {
    const out = await run({ secondStepRequired: true, lockedCount: 2 });
    expect(Object.keys(out)).toEqual(['session']);
    expect(calls).toEqual([]);
  });
});
