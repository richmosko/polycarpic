// The persona adapters. Each persona is a full ImportAdapter keyed by its provider id; like `fake` it stores no credential.
import type { Opener, Sealed } from '@poly/secrets';
import type { ImportAdapter, ProviderAccountInfo, Range, RawTxn, ReportedBalance } from '../adapter.ts';
import { balanceAt, generate } from './generate.ts';
import { PERSONA_1 } from './persona-1.ts';
import type { PersonaProfile } from './profile.ts';

export type { PersonaProfile } from './profile.ts';
export { generate, rowsOn } from './generate.ts';
export { PERSONA_1 };

/** Every registered persona, by provider id. */
export const PERSONAS: ReadonlyMap<string, PersonaProfile> = new Map([PERSONA_1].map((p) => [p.id, p]));

export const personaAccounts = (profile: PersonaProfile): ProviderAccountInfo[] => profile.accounts.map((a) => ({ ref: a.ref, name: a.name, numberMask: a.numberMask }));

export function personaAdapter(profile: PersonaProfile, _opener: Opener): ImportAdapter {
  return {
    id: profile.id,
    capabilities: ['transactions', 'balances'],
    connect: async () => null,
    listAccounts: async () => personaAccounts(profile),
    fetchTransactions: async (_cred: Sealed | null, accountRef: string, range: Range): Promise<RawTxn[]> => generate(profile, accountRef, range),
    fetchBalances: async (_cred: Sealed | null, accountRef: string): Promise<ReportedBalance[]> => {
      const b = balanceAt(profile, accountRef);
      return [{ providerAccountRef: accountRef, asOf: b.asOf, amount: b.amount, currency: 'USD' }];
    },
    revoke: async () => {},
  };
}

/** The adapter for a persona provider id, or null when none is registered. */
export function personaAdapterFor(provider: string, opener: Opener): ImportAdapter | null {
  const profile = PERSONAS.get(provider);
  return profile ? personaAdapter(profile, opener) : null;
}
