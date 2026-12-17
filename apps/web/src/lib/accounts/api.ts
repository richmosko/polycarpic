// The account writes (ruling §8). An error body is a code and nothing else; the page maps the code to the drawn words.
export type AccountCode = 'duplicate' | 'bad_name' | 'reserved_name' | 'range_full' | 'too_deep' | 'bad_parent' | 'bad_tag' | 'not_editable' | 'has_children' | 'has_balance' | 'in_use' | 'contra_has_entries' | 'contra_has_children' | 'contra_parent' | 'parent_inactive';
export type AccountAnswer =
  | { ok: true; id: string; number: string }
  | { ok: false; status: number; code: AccountCode | 'not_found' | 'sign_in' | 'failed' };
/** Kept for the screens that named the answer after the categories. */
export type CategoryAnswer = AccountAnswer;

const KNOWN = new Set<string>(['duplicate', 'bad_name', 'reserved_name', 'range_full', 'too_deep', 'bad_parent', 'bad_tag', 'not_editable', 'has_children', 'has_balance', 'in_use', 'contra_has_entries', 'contra_has_children', 'contra_parent', 'parent_inactive']);

async function call(method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown, fetcher: typeof fetch): Promise<AccountAnswer> {
  try {
    const r = await fetcher(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 204) return { ok: true, id: '', number: '' };
    const data: unknown = await r.json().catch(() => null);
    const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    if (r.status === 200 || r.status === 201) return { ok: true, id: typeof rec.id === 'string' ? rec.id : '', number: typeof rec.number === 'string' ? rec.number : '' };
    if (r.status === 401) return { ok: false, status: 401, code: 'sign_in' };
    if (r.status === 404) return { ok: false, status: 404, code: 'not_found' };
    const code = typeof rec.code === 'string' && KNOWN.has(rec.code) ? (rec.code as AccountCode) : 'failed';
    return { ok: false, status: r.status, code };
  } catch {
    return { ok: false, status: 0, code: 'failed' };
  }
}

const base = (entityId: string) => `/api/v1/entities/${encodeURIComponent(entityId)}/accounts`;
const one = (entityId: string, accountId: string) => `${base(entityId)}/${encodeURIComponent(accountId)}`;

/** `taxTag` is sent only under a category group; the server refuses it anywhere else. `contra` is the switch (POLY-215); under a contra account the server makes it contra whatever is sent. */
export const createAccount = (entityId: string, body: { parentId: string; name: string; taxTag?: string; contra?: boolean }, fetcher: typeof fetch = fetch) => call('POST', base(entityId), body, fetcher);
/** Edit account (POLY-215 §3): the name and the contra flag in one transaction; a refusal saves neither. */
export const editAccount = (entityId: string, accountId: string, body: { name: string; contra: boolean }, fetcher: typeof fetch = fetch) => call('PATCH', one(entityId, accountId), body, fetcher);
export const setInactive = (entityId: string, accountId: string, inactive: boolean, fetcher: typeof fetch = fetch) => call('PATCH', one(entityId, accountId), { inactive }, fetcher);
export const removeAccount = (entityId: string, accountId: string, fetcher: typeof fetch = fetch) => call('DELETE', one(entityId, accountId), undefined, fetcher);
