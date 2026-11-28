// What Settings shows for each provider, from GET /list-accounts (DESIGN 5.15, ruling R11). This only decides what to draw: the sign-in service
// refuses an unlink of the last account itself.
import { PROVIDER_NAME, PROVIDER_ORDER, type Provider } from './notice.ts';

export type LinkedAccount = { id: string; providerId: string; createdAt: string };
export type ProviderRow = { provider: Provider; account: LinkedAccount | null; onlyWayIn: boolean };

export const hasPassword = (accounts: readonly LinkedAccount[]): boolean => accounts.some((a) => a.providerId === 'credential');

export function providerRows(configured: readonly Provider[], accounts: readonly LinkedAccount[]): ProviderRow[] {
  return PROVIDER_ORDER.filter((p) => configured.includes(p)).map((provider) => {
    const account = accounts.find((a) => a.providerId === provider) ?? null;
    return { provider, account, onlyWayIn: account !== null && accounts.length === 1 };
  });
}

/** Under the only way in. It names the provider to link first only when this instance offers one. */
export function onlyWayInHelp(provider: Provider, configured: readonly Provider[]): string {
  const other = PROVIDER_ORDER.find((p) => p !== provider && configured.includes(p));
  return other ? `Your only way to sign in. Link ${PROVIDER_NAME[other]} first, so you keep a way in.` : 'This is your only way to sign in, so it stays linked.';
}

/** "Nov 12, 2026". */
export const linkedDate = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
