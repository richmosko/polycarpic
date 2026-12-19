// The persona adapters. Each persona is a full ImportAdapter keyed by its provider id; like `fake` it stores no credential.
import { encodeFakeRows } from '@poly/parse';
import type { Opener, Sealed } from '@poly/secrets';
import type { FetchedInput, ImportAdapter, ProviderAccountInfo, ProviderAccountType, Range, ReportedBalance } from '../adapter.ts';
import { balanceAt, generatePersonaRows } from './generate.ts';
import { persona1 } from './persona-1.ts';
import { persona2a } from './persona-2a.ts';
import { persona2b } from './persona-2b.ts';
import { persona2h } from './persona-2h.ts';
import type { PersonaProfile } from './profile.ts';

export type { CrossHardCase, CrossLeg, CrossTransfer, PersonaProfile, TransferBook } from './profile.ts';
export { generatePersonaRows, rowsOn } from './generate.ts';
export { COUPLE_TRANSFERS } from './couple-book.ts';
export { persona1, persona2a, persona2b, persona2h };

/** Every registered persona, by provider id. The couple is three: each person, and their household. */
export const PERSONAS = {
  'fake-persona-1': persona1,
  'fake-persona-2a': persona2a,
  'fake-persona-2b': persona2b,
  'fake-persona-2h': persona2h,
} as const satisfies Readonly<Record<string, PersonaProfile>>;

/** A persona account's kind as the custodial type it is reported as. */
const TYPE_OF_KIND: Readonly<Record<PersonaProfile['accounts'][number]['kind'], ProviderAccountType>> = { checking: 'checking', savings: 'savings', card: 'credit_card', brokerage: 'brokerage' };

/** A persona's accounts with their type; a persona names no institution. */
export const personaAccounts = (profile: PersonaProfile): ProviderAccountInfo[] =>
  profile.accounts.map((a) => ({ ref: a.ref, name: a.name, numberMask: a.numberMask, accountType: TYPE_OF_KIND[a.kind] }));

export function personaAdapter(profile: PersonaProfile, _opener: Opener): ImportAdapter {
  return {
    id: profile.id,
    capabilities: ['transactions', 'balances'],
    connect: async () => null,
    listAccounts: async () => personaAccounts(profile),
    // POLY-196: the generator stays in the worker (our code, not input); its rows cross to the sandbox as `fake-rows/1` bytes.
    fetchTransactionInput: async (_cred: Sealed | null, accountRef: string, range: Range): Promise<FetchedInput> => ({ format: 'fake-rows/1', bytes: encodeFakeRows(generatePersonaRows(profile, accountRef, range)) }),
    fetchBalances: async (_cred: Sealed | null, accountRef: string): Promise<ReportedBalance[]> => {
      const b = balanceAt(profile, accountRef);
      return [{ providerAccountRef: accountRef, asOf: b.asOf, amount: b.amount, currency: 'USD' }];
    },
    revoke: async () => {},
  };
}

/** The adapter for a persona provider id, or null when none is registered. */
export function personaAdapterFor(provider: string, opener: Opener): ImportAdapter | null {
  const profile = Object.hasOwn(PERSONAS, provider) ? (PERSONAS as Readonly<Record<string, PersonaProfile>>)[provider] : undefined;
  return profile ? personaAdapter(profile, opener) : null;
}
