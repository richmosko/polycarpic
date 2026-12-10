// The category writes (ruling §8). An error body is a code and nothing else; the page maps the code to the drawn words.
export type CategoryAnswer =
  | { ok: true; id: string; number: string }
  | { ok: false; status: number; code: 'duplicate' | 'bad_name' | 'range_full' | 'bad_parent' | 'bad_tag' | 'not_found' | 'sign_in' | 'failed' };

const KNOWN = new Set(['duplicate', 'bad_name', 'range_full', 'bad_parent', 'bad_tag']);

async function call(method: 'POST' | 'PATCH', path: string, body: unknown, fetcher: typeof fetch): Promise<CategoryAnswer> {
  try {
    const r = await fetcher(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await r.json().catch(() => null);
    const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    if (r.status === 200 || r.status === 201) return { ok: true, id: typeof rec.id === 'string' ? rec.id : '', number: typeof rec.number === 'string' ? rec.number : '' };
    if (r.status === 401) return { ok: false, status: 401, code: 'sign_in' };
    if (r.status === 404) return { ok: false, status: 404, code: 'not_found' };
    const code = typeof rec.code === 'string' && KNOWN.has(rec.code) ? (rec.code as 'duplicate') : 'failed';
    return { ok: false, status: r.status, code };
  } catch {
    return { ok: false, status: 0, code: 'failed' };
  }
}

const base = (entityId: string) => `/api/v1/entities/${encodeURIComponent(entityId)}/categories`;

export const addCategory = (entityId: string, body: { parentId: string; name: string; taxTag: string }, fetcher: typeof fetch = fetch) => call('POST', base(entityId), body, fetcher);
export const renameCategory = (entityId: string, accountId: string, name: string, fetcher: typeof fetch = fetch) =>
  call('PATCH', `${base(entityId)}/${encodeURIComponent(accountId)}`, { name }, fetcher);
