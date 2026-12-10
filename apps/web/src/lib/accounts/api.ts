// The account writes (ruling §8). An error body is a code and nothing else; the page maps the code to the drawn words.
export type AccountCode = 'duplicate' | 'bad_name' | 'range_full' | 'bad_parent' | 'bad_tag' | 'not_editable' | 'has_children' | 'has_balance' | 'in_use';
export type AccountAnswer =
  | { ok: true; id: string; number: string }
  | { ok: false; status: number; code: AccountCode | 'not_found' | 'sign_in' | 'failed' };
/** Kept for the screens that named the answer after the categories. */
export type CategoryAnswer = AccountAnswer;

const KNOWN = new Set<string>(['duplicate', 'bad_name', 'range_full', 'bad_parent', 'bad_tag', 'not_editable', 'has_children', 'has_balance', 'in_use']);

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

/** `taxTag` is sent only under a category group; the server refuses it anywhere else. */
export const createAccount = (entityId: string, body: { parentId: string; name: string; taxTag?: string }, fetcher: typeof fetch = fetch) => call('POST', base(entityId), body, fetcher);
export const renameAccount = (entityId: string, accountId: string, name: string, fetcher: typeof fetch = fetch) => call('PATCH', one(entityId, accountId), { name }, fetcher);
export const setInactive = (entityId: string, accountId: string, inactive: boolean, fetcher: typeof fetch = fetch) => call('PATCH', one(entityId, accountId), { inactive }, fetcher);
export const removeAccount = (entityId: string, accountId: string, fetcher: typeof fetch = fetch) => call('DELETE', one(entityId, accountId), undefined, fetcher);
