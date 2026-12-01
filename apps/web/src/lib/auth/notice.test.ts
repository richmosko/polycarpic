import { describe, expect, it } from 'vitest';
import { linkNotice, signInNotice, signUpNotice } from './notice.ts';

const q = (s: string) => new URLSearchParams(s);

describe('the redirect notices come from fixed lists', () => {
  it('Login knows provider and timeout only', () => {
    expect(signInNotice(q('error=provider&provider=google'))).toEqual({ kind: 'provider', provider: 'google' });
    expect(signInNotice(q('error=timeout&provider=github'))).toEqual({ kind: 'timeout', provider: 'github' });
    expect(signInNotice(q('error=invite_only&provider=google'))).toBeNull();
  });
  it('Sign up knows all five, the new-account cap with them [red if: a refused provider sign-up reads as a plain page]', () => {
    for (const kind of ['provider', 'timeout', 'invite_only', 'address', 'cap']) expect(signUpNotice(q(`error=${kind}&provider=github`))).toEqual({ kind, provider: 'github' });
  });
  it('an unknown or missing value gives the plain page', () => {
    for (const s of ['', 'error=provider', 'provider=google', 'error=provider&provider=<b>x</b>', 'error=nope&provider=google', 'error=toString&provider=google']) {
      expect(signUpNotice(q(s)), s).toBeNull();
      expect(signInNotice(q(s)), s).toBeNull();
    }
  });
  it('the Settings return notes', () => {
    for (const v of ['ok', 'refused', 'provider', 'timeout']) expect(linkNotice(q(`link=${v}`))).toBe(v);
    expect(linkNotice(q('link=other'))).toBeNull();
  });
});
