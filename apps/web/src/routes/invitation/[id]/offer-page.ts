// POLY-174 R4: the signed-in invitation page's words (wording.md §3) and what each answer to Accept and Decline does. The page picks its text
// by status and code, never from the server.
import { isRoleOffer, type MyOffer } from '../../../lib/notifications/offer';

export const article = (role: string): string => (role === 'owner' ? 'an' : 'a');

export function offerCopy(o: MyOffer): { title: string; subtitle: string; returned: string } {
  const where = o.entityName;
  const become = `${article(o.role)} ${o.role}`;
  return isRoleOffer(o)
    ? { title: `${o.inviterName} offered you the ${o.role} role on ${where}`, subtitle: `You’re a ${o.currentRole} of ${where} now. Accept to become ${become}.`, returned: `Accept to finish becoming ${become} of ${where}.` }
    : { title: `${o.inviterName} invited you to ${where}`, subtitle: `Accept to see ${where} in Polycarpic. You decide; nothing is shared until you accept.`, returned: `Accept to finish joining ${where}.` };
}

export const stepUpAction = (o: MyOffer): string => `Accepting the ${o.role} role on ${o.entityName}`;

export function setUpCopy(o: MyOffer): { subtitle: string; passwordNote: string } {
  const next = 'Next we email you a code, then you choose a passkey or an authenticator app. If you stop here,';
  return isRoleOffer(o)
    ? { subtitle: `You accepted ${o.inviterName}’s offer of the ${o.role} role. Set this up to become ${article(o.role)} ${o.role} of ${o.entityName}.`, passwordNote: `${next} the offer waits for you; you stay a ${o.currentRole} until this is done.` }
    : { subtitle: `You accepted ${o.inviterName}’s invitation. Set this up to open ${o.entityName}.`, passwordNote: `${next} the invitation waits for you; you’re never added without this.` };
}

export const declineCopy = (o: MyOffer): string => (isRoleOffer(o) ? `Decline the ${o.role} role on ${o.entityName}?` : `Decline ${o.inviterName}’s invitation to ${o.entityName}?`);

export function declinedCopy(o: MyOffer): { line: string; button: string; href: string } {
  const seen = `${o.inviterName} will see that you declined.`;
  return isRoleOffer(o)
    ? { line: `You’re still a ${o.currentRole} of ${o.entityName}. ${seen}`, button: `Open ${o.entityName}`, href: `/dashboard?entity=${o.entityId}` }
    : { line: `Nothing from ${o.entityName} was shared with you. ${seen}`, button: 'Go to your dashboard', href: '/dashboard' };
}

const RESULTS = ['joined', 'raised', 'no_change', 'setup'] as const;
type Refused = { kind: 'unavailable' | 'too-many' | 'sign-in' | 'failed' };
export type Accepted = { kind: (typeof RESULTS)[number]; entityId: string } | { kind: 'step-up' } | Refused;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function post(path: string, fetcher: typeof fetch): Promise<{ status: number; body: { code?: unknown; result?: unknown; entityId?: unknown } }> {
  try {
    const r = await fetcher(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const body: unknown = await r.json().catch(() => null);
    return { status: r.status, body: body && typeof body === 'object' ? body : {} };
  } catch {
    return { status: 0, body: {} };
  }
}

const refused = (status: number): Refused => ({ kind: status === 404 ? 'unavailable' : status === 429 ? 'too-many' : status === 401 ? 'sign-in' : 'failed' });

/** `checked` is true for the press after Confirm it's you: the check is never asked for twice for one press. */
export async function accept(id: string, checked: boolean, fetcher: typeof fetch = fetch): Promise<Accepted> {
  const { status, body } = await post(`/api/v1/me/offers/${encodeURIComponent(id)}/accept`, fetcher);
  if (status === 403 && body.code === 'step_up_required' && !checked) return { kind: 'step-up' };
  if (status !== 200) return refused(status);
  const kind = RESULTS.find((r) => r === body.result);
  return kind && typeof body.entityId === 'string' && UUID.test(body.entityId) ? { kind, entityId: body.entityId } : { kind: 'failed' };
}

export async function decline(id: string, fetcher: typeof fetch = fetch): Promise<{ kind: 'declined' } | Refused> {
  const { status } = await post(`/api/v1/me/offers/${encodeURIComponent(id)}/decline`, fetcher);
  return status === 204 ? { kind: 'declined' } : refused(status);
}
