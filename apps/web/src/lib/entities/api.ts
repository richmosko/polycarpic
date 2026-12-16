// The Entities screen's changes go through /api/v1 as JSON (ruling R4). An error body is a code and nothing else (seceng S7): the page
// maps the code to the drawn words, and nothing the service sends is ever shown.
import type { Role } from './copy';
import { readRefusal, type CopyRefusal } from './templates';

export type Answer = { status: number; code: string | null; withdrawnOffer?: Role };

export async function send(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, fetcher: typeof fetch = fetch): Promise<Answer> {
  try {
    // A DELETE carries no body: the origin check alone covers it.
    const r = await fetcher(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await r.json().catch(() => null);
    const code = data && typeof data === 'object' ? (data as { code?: unknown }).code : null;
    const offer = data && typeof data === 'object' ? (data as { withdrawnOffer?: unknown }).withdrawnOffer : null;
    return { status: r.status, code: typeof code === 'string' ? code : null, ...(offer === 'viewer' || offer === 'manager' || offer === 'owner' ? { withdrawnOffer: offer } : {}) };
  } catch {
    return { status: 0, code: null };
  }
}

/** The one request a confirmed change makes; after Confirm it's you the same one is sent again. */
export function sendChange(
  change: { kind: 'lower' | 'remove'; to?: string; entity: { id: string }; member: { userId: string } },
  fetcher: typeof fetch = fetch,
): Promise<Answer> {
  const path = `/api/v1/entities/${encodeURIComponent(change.entity.id)}/members/${encodeURIComponent(change.member.userId)}`;
  return change.kind === 'remove' ? send('DELETE', path, undefined, fetcher) : send('PATCH', path, { role: change.to }, fetcher);
}

export type Outcome = 'applied' | 'sign-in' | 'step-up' | 'failed';

/**
 * What the page does with a change's answer. The server decides whether a fresh check is needed (seceng S13). `checked` is true for
 * the request sent after one: it is never asked for twice, so a second refusal is a failure.
 */
export function outcomeOf(r: Answer, checked: boolean): Outcome {
  if (r.status === 200 || r.status === 201 || r.status === 204) return 'applied';
  if (r.status === 401) return 'sign-in';
  if (r.status === 403 && r.code === 'step_up_required' && !checked) return 'step-up';
  return 'failed';
}

/**
 * POST /entities (POLY-209). Like `send`, but it also reads the few fields New entity needs, each by name and type: the new entity's
 * id and the copy's counts on 201, and a copy refusal's fields (ruling Addendum 1 §1). Nothing else of the body reaches the page.
 */
export type Created = Answer & { id: string | null; categories: number | null; others: number | null; refusal: CopyRefusal | null };
export async function createEntity(body: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<Created> {
  try {
    const r = await fetcher('/api/v1/entities', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await r.json().catch(() => null);
    const b = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    return {
      status: r.status,
      code: typeof b.code === 'string' ? b.code : null,
      id: r.status === 201 && typeof b.id === 'string' ? b.id : null,
      categories: r.status === 201 ? num(b.categories) : null,
      others: r.status === 201 ? num(b.others) : null,
      refusal: readRefusal(r.status, data),
    };
  } catch {
    return { status: 0, code: null, id: null, categories: null, others: null, refusal: null };
  }
}
