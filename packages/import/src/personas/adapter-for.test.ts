// POLY-201a: adapterFor resolves the stub and every registered persona, and still refuses an unknown provider.
import { describe, expect, it, vi } from 'vitest';
import type { Opener } from '@poly/secrets';
import { adapterFor } from '../ingest.ts';
import { PERSONAS } from './index.ts';

const opener = { use: vi.fn() } as unknown as Opener;

describe('adapterFor', () => {
  it('resolves fake and every registered persona id to an adapter with that id', () => {
    expect(adapterFor('fake', opener).id).toBe('fake');
    expect(Object.keys(PERSONAS).length).toBeGreaterThan(0);
    for (const id of Object.keys(PERSONAS)) expect(adapterFor(id, opener).id).toBe(id);
  });
  it('refuses an unknown provider, and a near-miss of a persona id', () => {
    expect(() => adapterFor('plaid', opener)).toThrow('no import adapter for provider plaid');
    expect(() => adapterFor('fake-persona-999', opener)).toThrow(/no import adapter/);
    expect(() => adapterFor('', opener)).toThrow(/no import adapter/);
  });
});
