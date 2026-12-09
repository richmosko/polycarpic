// The adapters this package knows, and the one registry of the providers a user may link (POLY-194 ruling §3). Everything else imports the
// fake source through here. The path is written with `../src/` on purpose: the mail package's guard (R1.6) greps every non-test source for
// one relative-path spelling of its own fake, to keep that fake out of services.
import type { ProviderAccountInfo } from '../src/adapter.ts';
import { FAKE_ACCOUNTS } from '../src/fake.ts';
import { PERSONAS, personaAccounts } from '../src/personas/index.ts';

export { fakeAdapter, FAKE_ACCOUNTS } from '../src/fake.ts';
export { PERSONAS, persona1, personaAdapterFor, personaAccounts } from '../src/personas/index.ts';

export interface LinkableProvider {
  id: string;
  name: string;
  description: string;
  /** The connect dialog's eyebrow group; both fake families sit under Test data. */
  group: 'test_data';
}

/** `fake`, or an id that starts `fake-`: served in process, never a network adapter, never a credential. */
export const isFakeProvider = (id: string): boolean => id === 'fake' || id.startsWith('fake-');

/** `fake` first, then one entry per persona, built from PERSONAS and never typed out as a list. */
export const LINKABLE_PROVIDERS: readonly LinkableProvider[] = [
  { id: 'fake', name: 'Fake source', description: 'Made-up test data: three accounts with generated transactions.', group: 'test_data' },
  ...Object.values(PERSONAS).map((p): LinkableProvider => ({ id: p.id, name: p.name, description: p.description, group: 'test_data' })),
];

export const isLinkableProvider = (id: string): boolean => LINKABLE_PROVIDERS.some((p) => p.id === id);

/** The accounts a provider shares when it is linked. An id outside the registry is a programming error. */
export function discoveredAccounts(provider: string): ProviderAccountInfo[] {
  if (provider === 'fake') return FAKE_ACCOUNTS.map((a) => ({ ...a }));
  if (Object.hasOwn(PERSONAS, provider)) return personaAccounts(PERSONAS[provider]!);
  throw new TypeError(`not a linkable provider: ${provider}`);
}
