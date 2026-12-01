// Starting a provider round trip (ruling R3, R11). The sign-in service takes exactly { provider, invitationToken? }, sets its own redirect targets
// and answers with the provider's address. The page decides nothing: it follows that address, or shows the state for the refusal.
import { api } from '../second-step/auth-api.ts';
import type { Provider } from './notice.ts';

export type Start = { kind: 'go'; url: string } | { kind: 'wrong-code' } | { kind: 'cap' } | { kind: 'limited' } | { kind: 'failed' };

export async function startProvider(provider: Provider, invitationToken?: string): Promise<Start> {
  const r = await api<{ url?: unknown }>('POST', '/sign-in/social', invitationToken === undefined ? { provider } : { provider, invitationToken });
  if (r.ok && typeof r.body.url === 'string') return { kind: 'go', url: r.body.url };
  if (r.status === 429) return { kind: 'limited' };
  if (r.status === 403 && r.body.code === 'new_account_cap') return { kind: 'cap' };
  return r.status === 403 && r.body.code === 'invitation_required' ? { kind: 'wrong-code' } : { kind: 'failed' };
}
