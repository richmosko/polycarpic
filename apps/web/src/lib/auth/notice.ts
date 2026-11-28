// What the sign-in service's redirect asked a page to say (ruling R4, R11). Both values come from fixed lists: an unknown one gives the plain page,
// and nothing from the query is ever put on the page.
export type Provider = 'google' | 'github';
export const PROVIDER_ORDER: readonly Provider[] = ['google', 'github'];
export const PROVIDER_NAME: Readonly<Record<Provider, string>> = { google: 'Google', github: 'GitHub' };

const pick = <T extends string>(list: readonly T[], value: string | null): T | null => list.find((v) => v === value) ?? null;

function notice<K extends string>(kinds: readonly K[], query: URLSearchParams): { kind: K; provider: Provider } | null {
  const kind = pick(kinds, query.get('error'));
  const provider = pick(PROVIDER_ORDER, query.get('provider'));
  return kind && provider ? { kind, provider } : null;
}

export const signInNotice = (query: URLSearchParams) => notice(['provider', 'timeout'] as const, query);
export const signUpNotice = (query: URLSearchParams) => notice(['provider', 'timeout', 'invite_only', 'address'] as const, query);
export const LINK_NOTICES = ['ok', 'refused', 'provider', 'timeout'] as const;
export const linkNotice = (query: URLSearchParams) => pick(LINK_NOTICES, query.get('link'));
