// The provider registry (POLY-194 ruling §3): the accounts a link inserts are the persona's own, masks included. Titles end with [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { discoveredAccounts, FAKE_ACCOUNTS, isFakeProvider, LINKABLE_PROVIDERS, linkableProviders, PERSONAS } from './adapters.ts';

describe('the registry', () => {
  it('every persona id starts fake- and equals its profile id, and every fake-family entry is group test  [red if: a persona is keyed other than by its id]', () => {
    for (const [key, profile] of Object.entries(PERSONAS)) {
      expect(key).toMatch(/^fake-/);
      expect(profile.id).toBe(key);
    }
    for (const p of LINKABLE_PROVIDERS.filter((x) => isFakeProvider(x.id))) expect(p.group).toBe('test');
  });

  it('lists fake first, then one entry per persona  [red if: the list is typed out and a persona is missed]', () => {
    expect(LINKABLE_PROVIDERS.map((p) => p.id)).toEqual(['fake', ...Object.keys(PERSONAS)]);
  });

  it('production drops every fake-family id, other modes keep them  [red if: the filter reads one id]', () => {
    expect(linkableProviders('production')).toEqual([]);
    expect(linkableProviders('staging')).toEqual(LINKABLE_PROVIDERS);
    expect(linkableProviders('development')).toEqual(LINKABLE_PROVIDERS);
  });

  it("a persona's discovered accounts carry its profile's refs, names and last-four masks  [red if: the mask is dropped on the way to the link]", () => {
    for (const [id, profile] of Object.entries(PERSONAS)) {
      expect(discoveredAccounts(id as keyof typeof PERSONAS)).toEqual(profile.accounts.map((a) => ({ ref: a.ref, name: a.name, numberMask: a.numberMask, accountType: a.kind === 'card' ? 'credit_card' : a.kind })));
      for (const a of discoveredAccounts(id as keyof typeof PERSONAS)) expect(a.numberMask).toMatch(/^[0-9A-Z]{4}$/);
    }
    expect(discoveredAccounts('fake')).toEqual(FAKE_ACCOUNTS.map((a) => ({ ...a })));
  });

  it('an id outside the registry throws  [red if: an unknown id falls back to the fake accounts]', () => {
    expect(() => discoveredAccounts('fake-persona-999' as never)).toThrow(TypeError);
  });
});
