// POLY-174 R4: what the invitation page does with the token its link carried. The token is held in memory by the page: taken from the address
// bar once, sent in a request body only, and put in an address in one place, Sign up's hold (POLY-87). The page's text follows the status,
// never anything the service says.
export function takeToken(href: string): { token: string | null; clean: string } {
  const url = new URL(href);
  const token = url.searchParams.get('token');
  url.searchParams.delete('token');
  return { token: token || null, clean: url.pathname + url.search + url.hash };
}

export const signUpPath = (token: string | null): string => (token ? `/sign-up?${new URLSearchParams({ invitation: token })}` : '/sign-up');

export type Found = { kind: 'offer'; id: string } | { kind: 'joined'; entityId: string } | { kind: 'dead' | 'too-many' | 'signed-out' | 'failed' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export async function lookUp(token: string, fetcher: typeof fetch = fetch): Promise<Found> {
  try {
    const r = await fetcher('/api/v1/me/offers/lookup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
    if (r.status === 404 || r.status === 400) return { kind: 'dead' };
    if (r.status === 429) return { kind: 'too-many' };
    if (r.status === 401) return { kind: 'signed-out' };
    if (r.status !== 200) return { kind: 'failed' };
    const body = (await r.json()) as { id?: unknown; joinedEntity?: unknown } | null;
    if (uuid(body?.id)) return { kind: 'offer', id: body.id };
    if (uuid(body?.joinedEntity)) return { kind: 'joined', entityId: body.joinedEntity };
    return { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}
