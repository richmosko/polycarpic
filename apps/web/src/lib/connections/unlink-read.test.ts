// POLY-194 N34 (seceng A5): the closure the re-read calls reads the connections list and nothing else. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { unlinkRead } from './unlink-read';

const ID = '0b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const E = '1b7c1d52-6a0e-4c4b-9d55-1f2a3b4c5d6e';
const conn = (state: string) => ({
  id: ID, provider: 'fake', providerName: 'Fake source', sourceType: 'aggregator', linkHealth: 'ok', state, linkedAt: '2026-12-01T10:00:00Z', unlinkedAt: null,
  linkedByMe: true, canUnlink: true, accounts: [], canSync: false, syncRequestedAt: null, syncFreeAt: null, canAskAgain: false, lastBatch: null, forReview: 0,
});
const view = (state: string) => ({ canLink: true, canMap: true, linkOn: true, canSchedule: true, importSchedule: { schedule: '6h', isDefault: true }, providers: [], connections: [conn(state)] });
const answer = (state: string) => new Response(JSON.stringify(view(state)), { status: 200, headers: { 'content-type': 'application/json' } });

function run(before: string, after: string) {
  const calls: { url: string; method: string }[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? 'GET' });
    return answer(after);
  }) as typeof fetch;
  const seen: string[] = [];
  const applied: unknown[] = [];
  const read = unlinkRead({
    entity: () => E,
    current: () => view(before) as never,
    apply: (v) => applied.push(v),
    onunlinked: (c) => seen.push(c.id),
    fetcher,
  });
  return { read, calls, seen, applied };
}

describe('the closure the unlinking re-read calls', () => {
  it('makes one GET of the connections list and no other request [red if: it writes, or reads another route]', async () => {
    const h = run('unlinking', 'unlinking');
    expect(await h.read()).toBe(true);
    expect(h.calls).toEqual([{ url: `/api/v1/entities/${E}/connections`, method: 'GET' }]);
  });
  it('says the revoke is done when nothing is unlinking, and names the connection that was [red if: a finished unlink is not noticed or keeps the re-read going]', async () => {
    const h = run('unlinking', 'unlinked');
    expect(await h.read()).toBe(false);
    expect(h.seen).toEqual([ID]);
    expect(h.applied).toHaveLength(1);
  });
  it('does not announce a connection that was never unlinking [red if: an old tombstone raises the banner]', async () => {
    const h = run('unlinked', 'unlinked');
    await h.read();
    expect(h.seen).toEqual([]);
  });
  it('an unreadable answer ends the re-read and changes nothing on screen [red if: a failed read keeps polling or applies partial data]', async () => {
    const calls: string[] = [];
    const read = unlinkRead({
      entity: () => E,
      current: () => view('unlinking') as never,
      apply: () => calls.push('apply'),
      onunlinked: () => calls.push('unlinked'),
      fetcher: (async () => new Response('{"canLink":true}', { status: 200 })) as typeof fetch,
    });
    expect(await read()).toBe(false);
    expect(calls).toEqual([]);
  });
  it('the file imports the list read and no write [red if: a link, map or unlink call is reachable from the re-read’s file]', () => {
    const src = readFileSync(fileURLToPath(new URL('./unlink-read.ts', import.meta.url)), 'utf8');
    const imports = [...src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)].map((m) => `${m[2]}: ${m[1]!.trim()}`);
    expect(imports.filter((i) => i.startsWith('./api'))).toEqual(['./api: readConnections']);
    expect(src).not.toMatch(/\b(linkConnection|mapProviderAccount|unlinkConnection|invalidateAll|goto)\b/);
  });
});
