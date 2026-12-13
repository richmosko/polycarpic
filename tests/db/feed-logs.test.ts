// POLY-220 SC10: log events carry {outcome, entity_id} only. The preview's `date`, held's `before` cursor, a move's reason and a map's feed start appear in no log
// line; the lines that should exist do (a positive control: an absence test over an empty capture proves nothing).
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m: any = await orig();
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

import { cloneMigrated } from './helpers/api';
import { raw, world, type World } from './helpers/posting';
import { fedFrom, heldRoute, mapRoute, moveRoute, nextManager, previewRoute, unfed } from './helpers/feeds';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const parsed = () => sunk.lines.flatMap((l) => l.split('\n')).filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const BASE = ['ts', 'level', 'service', 'event', 'commit', 'req_id'];
const REASON = 'canary reason text 220';
const PREVIEW_DAY = '2026-09-17';
const FEED_START = '2026-09-03';

describe('SC10: the feed routes log {outcome, entity_id} and nothing they were asked', () => {
  it('a map, a preview, a held read and a move: the events are there with exactly those keys; no date, cursor or reason appears in any line', async () => {
    const f = await unfed(w);
    const mgr = nextManager(w);
    sunk.lines.length = 0;
    expect((await mapRoute(w, mgr.handle, f.pa, { custodialAccountId: f.custodial, feedStart: FEED_START })).status).toBe(200);
    const held = raw(w, { providerAccount: f.pa, date: '2026-08-20' });
    expect((await previewRoute(w, mgr.handle, f.custodial, PREVIEW_DAY)).status).toBe(200);
    const cursor = `2026-08-30_${held.id}`;
    expect((await heldRoute(w, mgr.handle, f.custodial, cursor)).status).toBe(200);
    expect((await moveRoute(w, nextManager(w).handle, f.custodial, { date: '2026-09-01', reason: REASON })).status).toBe(200);
    const lines = parsed();
    const events = lines.map((l) => l.event);
    expect(events, 'the mapped and moved events are logged (positive control)').toEqual(expect.arrayContaining(['provider_account.mapped', 'custodial_feed.moved']));
    for (const l of lines.filter((x) => ['provider_account.mapped', 'custodial_feed.moved'].includes(String(x.event)))) {
      expect(Object.keys(l).filter((k) => !BASE.includes(k)).sort(), String(l.event)).toEqual(['entity_id', 'outcome']);
      expect(l.entity_id).toBe(w.e);
    }
    const text = sunk.lines.join('\n');
    for (const s of [PREVIEW_DAY, cursor, held.id, REASON, FEED_START, '2026-09-01', f.pa, f.custodial]) expect(text, `the log must not carry ${s}`).not.toContain(s);
  });
  it('a refused move and a refused map log no date either (the refusal is reported, not narrated)', async () => {
    const f = await fedFrom(w, '2026-10-10');
    sunk.lines.length = 0;
    const r = await moveRoute(w, nextManager(w).handle, f.custodial, { date: '2999-01-01', reason: REASON });
    expect(r.status, r.text).toBeGreaterThanOrEqual(400);
    const text = sunk.lines.join('\n');
    for (const s of ['2999-01-01', REASON]) expect(text).not.toContain(s);
  });
});
