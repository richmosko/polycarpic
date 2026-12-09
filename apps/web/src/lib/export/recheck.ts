// POLY-110 R7: the re-check posts the file's first-line object and nothing else. Its answer is {result, journal_number, code} and the page words it.
export type RecheckResult = 'unchanged' | 'changed' | 'not_reached' | 'no_head' | 'not_this_entity';
export type RecheckAnswer = { result: RecheckResult; journal_number: string | null; code: string | null };
/** The page state a re-check lands in: an answer, or the first line was unreadable (no request, 413 or 400), or the request itself failed. */
export type RecheckOutcome = { kind: 'answer'; answer: RecheckAnswer } | { kind: 'unreadable' } | { kind: 'failed' };

const RESULTS: readonly string[] = ['unchanged', 'changed', 'not_reached', 'no_head', 'not_this_entity'];

export async function recheck(entityId: string, header: Record<string, unknown>, fetchFn: typeof fetch = fetch): Promise<RecheckOutcome> {
  let res: Response;
  try {
    res = await fetchFn(`/api/v1/entities/${encodeURIComponent(entityId)}/export/recheck`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(header),
    });
  } catch {
    return { kind: 'failed' };
  }
  if (res.status === 413 || res.status === 400) return { kind: 'unreadable' };
  if (!res.ok) return { kind: 'failed' };
  const b = (await res.json().catch(() => null)) as Partial<RecheckAnswer> | null;
  if (!b || typeof b.result !== 'string' || !RESULTS.includes(b.result)) return { kind: 'failed' };
  const n = b.journal_number;
  return { kind: 'answer', answer: { result: b.result as RecheckResult, journal_number: n === null || n === undefined ? null : String(n), code: typeof b.code === 'string' ? b.code : null } };
}
