// The adapters this package knows, and the one registry of the providers a user may link (POLY-194 ruling §3). Everything else imports the
// fake source through here. The path is written with `../src/` on purpose: the mail package's guard (R1.6) greps every non-test source for
// one relative-path spelling of its own fake, to keep that fake out of services.
import type { ProviderAccountInfo } from '../src/adapter.ts';
import { FAKE_ACCOUNTS } from '../src/fake.ts';
import { PERSONAS, personaAccounts } from '../src/personas/index.ts';

export { fakeAdapter, fakeRows, FAKE_ACCOUNTS } from '../src/fake.ts';
export { PERSONAS, persona1, personaAdapterFor, personaAccounts } from '../src/personas/index.ts';

/** Every id a user may link: `fake` and each persona's. */
export type LinkableProviderId = 'fake' | keyof typeof PERSONAS;

export interface LinkableProvider {
  id: LinkableProviderId;
  name: string;
  description: string;
  /** The connect dialog's eyebrow group: banks, cards and brokerages; files; test data. Every fake-family entry is `test`. */
  group: 'bank' | 'file' | 'test';
  /** How far back the provider shares history, in whole days; null when it declares none (POLY-253). */
  historyDays: number | null;
  /** POLY-204 R3: the calls a connection may make, scheduled or asked, done or failed. Mirrored by app.provider_sync_allowance (pin test). */
  sync: SyncAllowance;
}

/** POLY-204 R3: at most `perDay` runs per connection in any 24 hours, and no two within `minGapSeconds`. */
export interface SyncAllowance {
  perDay: number;
  minGapSeconds: number;
}

/** The fake family contacts no bank (unmeasured; the ruling's numbers). */
const FAKE_SYNC: SyncAllowance = Object.freeze({ perDay: 24, minGapSeconds: 600 });
/** A provider not in the registry: one run a day, the database function's same fail-safe answer. */
export const UNKNOWN_PROVIDER_SYNC: SyncAllowance = Object.freeze({ perDay: 1, minGapSeconds: 86_400 });

/** POLY-253: every persona generates two years of history. */
const PERSONA_HISTORY_DAYS = 730;

/** `fake`, or an id that starts `fake-`: served in process, never a network adapter, never a credential. */
export const isFakeProvider = (id: string): boolean => id === 'fake' || id.startsWith('fake-');

// Display texts are the design's. A persona's sits here, not on its profile (the profile is the generator's data).
const PERSONA_TEXT: Readonly<Record<keyof typeof PERSONAS, { name: string; description: string }>> = {
  'fake-persona-1': { name: 'Persona 1', description: "A household's month of everyday activity: checking, savings, a credit card and brokerage cash. No bank is contacted." },
  'fake-persona-2a': { name: 'Persona 2a', description: "One partner of a couple: their own pay, checking, savings and a credit card, and transfers to the shared household. No bank is contacted." },
  'fake-persona-2b': { name: 'Persona 2b', description: "The other partner of the couple: their own pay, checking, savings and a credit card, and transfers to the shared household. No bank is contacted." },
  'fake-persona-2h': { name: 'Persona 2h', description: "The couple's household: a joint checking account both partners pay into, for rent, bills and groceries, and joint savings. No bank is contacted." },
};

/** `fake` first, then one entry per persona, built from PERSONAS and never typed out as a list. */
export const LINKABLE_PROVIDERS: readonly LinkableProvider[] = [
  { id: 'fake', name: 'Fake source', description: 'Three accounts and a fixed set of sample transactions. No bank is contacted.', group: 'test', historyDays: null, sync: FAKE_SYNC },
  ...(Object.keys(PERSONAS) as (keyof typeof PERSONAS)[]).map((id): LinkableProvider => ({ id, ...PERSONA_TEXT[id], group: 'test', historyDays: PERSONA_HISTORY_DAYS, sync: FAKE_SYNC })),
];

/** The providers a caller may link in this mode: every fake-family id is removed in production (N11). */
export const linkableProviders = (appEnv: string): readonly LinkableProvider[] => LINKABLE_PROVIDERS.filter((p) => !(appEnv === 'production' && isFakeProvider(p.id)));

/** The history depth a provider declares, in days; null when it declares none or the id is not in the registry. */
export function providerHistoryDays(provider: string): number | null {
  return LINKABLE_PROVIDERS.find((p) => p.id === provider)?.historyDays ?? null;
}

/** The sync allowance a provider declares; the fake family (`fake`, `fake-*`) as the database's function, any other id UNKNOWN_PROVIDER_SYNC. */
export function providerSyncAllowance(provider: string): SyncAllowance {
  return LINKABLE_PROVIDERS.find((p) => p.id === provider)?.sync ?? (isFakeProvider(provider) ? FAKE_SYNC : UNKNOWN_PROVIDER_SYNC);
}

export const isLinkableProvider = (id: string): id is LinkableProviderId => LINKABLE_PROVIDERS.some((p) => p.id === id);

/** The accounts a provider shares when it is linked. An id outside the registry is a programming error. */
export function discoveredAccounts(provider: LinkableProviderId): ProviderAccountInfo[] {
  if (provider === 'fake') return FAKE_ACCOUNTS.map((a) => ({ ...a }));
  if (Object.hasOwn(PERSONAS, provider)) return personaAccounts(PERSONAS[provider]);
  throw new TypeError(`not a linkable provider: ${String(provider)}`);
}
