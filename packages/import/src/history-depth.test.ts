// POLY-253 (seceng A1): every provider a user may link, except the `fake` source, declares how far back its first import reads, so a provider
// cannot be added with an uncapped first read. `fake` is the one "declares none" case the window's tests use.
import { describe, expect, it } from 'vitest';
import { LINKABLE_PROVIDERS, providerHistoryDays } from './adapters.ts';

describe('history depth', () => {
  it('every registered provider but fake declares a positive whole number of days  [red if: a provider is registered with no depth, or a depth of zero, a fraction or a negative]', () => {
    const others = LINKABLE_PROVIDERS.filter((p) => p.id !== 'fake');
    expect(others.length, 'positive control: the registry holds providers besides fake').toBeGreaterThan(0);
    for (const p of others) {
      expect(Number.isInteger(p.historyDays), `${p.id} declares whole days`).toBe(true);
      expect(p.historyDays as number, p.id).toBeGreaterThan(0);
      expect(providerHistoryDays(p.id), `${p.id} through providerHistoryDays`).toBe(p.historyDays);
    }
  });
  it('fake declares none, and an id outside the registry has none  [red if: the no-depth case the window tests use disappears]', () => {
    expect(providerHistoryDays('fake')).toBeNull();
    expect(providerHistoryDays('not-a-provider')).toBeNull();
  });
});
