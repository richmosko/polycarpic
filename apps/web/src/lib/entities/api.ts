// The Entities screen's changes go through /api/v1 as JSON (ruling R4). An error body is a code and nothing else (seceng S7): the page
// maps the code to the drawn words, and nothing the service sends is ever shown.
export type Answer = { status: number; code: string | null };

export async function send(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, fetcher: typeof fetch = fetch): Promise<Answer> {
  try {
    // A DELETE carries no body: the origin check alone covers it.
    const r = await fetcher(path, body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await r.json().catch(() => null);
    const code = data && typeof data === 'object' ? (data as { code?: unknown }).code : null;
    return { status: r.status, code: typeof code === 'string' ? code : null };
  } catch {
    return { status: 0, code: null };
  }
}
