// POLY-253d (seams § 2; criterion 2): a refused map is logged as its own event, provider_account.map_refused, with exactly the keys
// ts, level, service, event, commit, req_id, outcome, entity_id, refusal: no account name, mask, institution, type, date or id of the account. The answer to the
// caller is unchanged. Positive controls: each refusal is there with its code, and an accepted map logs provider_account.mapped and no refusal.
// Titles end [red if: <mutation>].
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m: any = await orig();
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

import { cloneMigrated } from './helpers/api';
import { fedFrom, mapRoute, nextManager, unfed } from './helpers/feeds';
import { must } from './helpers/sql';
import { world, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const parsed = () => sunk.lines.flatMap((l) => l.split('\n')).filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const KEYS = ['commit', 'entity_id', 'event', 'level', 'outcome', 'refusal', 'req_id', 'service', 'ts'];
// Bank text and identifiers planted on the provider account and the custodial account: none may reach a log line.
const BANK_NAME = 'Canary Bank Account Qxz';
const BANK_MASK = 'Q7Z9';
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const START = '2026-10-10';

function refusedLines() {
  return parsed().filter((l) => l.event === 'provider_account.map_refused');
}

describe('a refused map is logged with entity and refusal code, and no bank text', () => {
  it('feed_open: one map_refused line with exactly the pinned keys; outcome refused, refusal feed_open, the entity; the answer is still 409 feed_open  [red if: the refusal is not logged, or the line carries another key]', async () => {
    const f = await fedFrom(w, START);
    const g = await unfed(w);
    must(`UPDATE public.provider_account SET name = '${BANK_NAME}', number_mask = '${BANK_MASK}' WHERE id = '${g.pa}'`, db);
    sunk.lines.length = 0;
    const r = await mapRoute(w, nextManager(w).handle, g.pa, { custodialAccountId: f.custodial, feedStart: START });
    expect(r.status, r.text).toBe(409);
    expect(r.body).toEqual({ code: 'feed_open' });
    const lines = refusedLines();
    expect(lines).toHaveLength(1);
    expect(Object.keys(lines[0]!).sort()).toEqual(KEYS);
    expect(lines[0]).toMatchObject({ outcome: 'refused', entity_id: w.e, refusal: 'feed_open' });
    const text = sunk.lines.join('\n');
    for (const s of [BANK_NAME, BANK_MASK, START, g.pa, f.custodial, g.custodial]) expect(text, `the log must not carry ${s}`).not.toContain(s);
  });

  it('future_date and not_found are logged by their codes, with no date  [red if: only some refusals are logged]', async () => {
    const g = await unfed(w);
    sunk.lines.length = 0;
    const future = await mapRoute(w, nextManager(w).handle, g.pa, { custodialAccountId: g.custodial, feedStart: tomorrow });
    expect(future.status, future.text).toBe(422);
    expect(future.body).toEqual({ code: 'future_date' });
    const viewer = await mapRoute(w, w.viewer.handle, g.pa, { custodialAccountId: g.custodial, feedStart: START });
    expect(viewer.status, viewer.text).toBe(404);
    const lines = refusedLines();
    expect(lines.map((l) => l.refusal)).toEqual(['future_date', 'not_found']);
    for (const l of lines) expect(Object.keys(l).sort()).toEqual(KEYS);
    expect(sunk.lines.join('\n')).not.toContain(tomorrow);
  });

  it('an accepted map logs provider_account.mapped and no map_refused (positive control)', async () => {
    const g = await unfed(w);
    sunk.lines.length = 0;
    const r = await mapRoute(w, nextManager(w).handle, g.pa, { custodialAccountId: g.custodial, feedStart: START });
    expect(r.status, r.text).toBe(200);
    expect(parsed().map((l) => l.event)).toContain('provider_account.mapped');
    expect(refusedLines()).toEqual([]);
  });
});
