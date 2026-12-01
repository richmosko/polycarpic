// What the sign-in service's redirect asked a page to say (ruling R4, R11). Both values come from fixed lists: an unknown one gives the plain page,
// and nothing from the query is ever put on the page.
export type Provider = 'google' | 'github';
export const PROVIDER_ORDER: readonly Provider[] = ['google', 'github'];
export const PROVIDER_NAME: Readonly<Record<Provider, string>> = { google: 'Google', github: 'GitHub' };

const pick = <T extends string>(list: readonly T[], value: string | null): T | null => list.find((v) => v === value) ?? null;

function notice<K extends string>(kinds: readonly K[], query: Query): { kind: K; provider: Provider } | null {
  const kind = pick(kinds, query.get('error'));
  const provider = pick(PROVIDER_ORDER, query.get('provider'));
  return kind && provider ? { kind, provider } : null;
}

export const signInNotice = (query: Query) => notice(['provider', 'timeout'] as const, query);
/** What the mailed sign-in link's refusal can name (BetterAuth 1.7.18, plugins/magic-link). It comes back with no provider. */
const LINK_ERRORS: ReadonlySet<string> = new Set(['INVALID_TOKEN', 'EXPIRED_TOKEN', 'ATTEMPTS_EXCEEDED', 'new_user_signup_disabled', 'user_not_found', 'failed_to_create_user', 'failed_to_create_session']);
/** Sign in's two notes that name no provider (DESIGN 5.16): a sign-in link that failed, and a session that ran out (`ended=1`). */
export function signInPlainNotice(query: Query): { kind: 'link' } | { kind: 'ended' } | null {
  if (query.get('provider') === null && LINK_ERRORS.has(query.get('error') ?? '')) return { kind: 'link' };
  return query.get('ended') === '1' ? { kind: 'ended' } : null;
}
export const signUpNotice = (query: Query) => notice(['provider', 'timeout', 'invite_only', 'address', 'cap'] as const, query);
export const LINK_NOTICES = ['ok', 'refused', 'provider', 'timeout'] as const;
export type LinkNotice = (typeof LINK_NOTICES)[number];
/** The one thing each of these reads from a query. */
type Query = Pick<URLSearchParams, 'get'>;
export const linkNotice = (query: Query) => pick(LINK_NOTICES, query.get('link'));
