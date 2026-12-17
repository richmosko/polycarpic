// POLY-244 (the lead's plan, item 6; from POLY-189): when two people ungroup the same imported entry at once, the loser answers 409
// already_corrected, never ungroup_groups. The race is held by the test, not by sleeping (process/cairn/reviews/POLY-244/test-seam.md item 6):
// W ungroups E in its own transaction and holds it open (uncommitted). L then starts on E. Every statement L sends passes through a hook on
// pg's Client.query, and W is committed at the first of:
//   (a) L sends a lock (FOR UPDATE, FOR NO KEY UPDATE or pg_advisory_xact_lock): L waits there on W's lock until W commits;
//   (b) L's read of whether E is reversed returns (before W's commit, so it says no); its result is held back from L until W has committed.
// So L always reads "not reversed" under W's open transaction and goes on after W's commit: the interleaving that gave 422 ungroup_groups.
// No pg_locks, pg_stat_activity or pg_terminate_backend (tests/ci C5); deterministic, so it runs in parallel. Titles end [red if: <wrong build>].
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as ledger from '../../packages/ledger/src/index.ts';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { ROOT } from './helpers/pg';
import { asUser, count, type World } from './helpers/posting';
import { cleaned, draftsOn, eachAlone, grouped, type Grouped } from './helpers/import-ungroup';

const pg: any = createRequire(join(ROOT, 'packages/db/package.json'))('pg');
const LOCK = /\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b|\bpg_advisory_xact_lock\b/i;
/** Step 3's read of the original: the EXISTS that answers whether E is reversed. */
const REVERSED_READ = /reverses_entry_id\s*=\s*e\.id\)\s*AS\s+reversed/i;

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await fedWorld(db); });
afterAll(async () => { await disconnect(); });

const textOf = (a: any[]): string => (typeof a[0] === 'string' ? a[0] : typeof a[0]?.text === 'string' ? a[0].text : '');
const ungroup = (tx: unknown, E: Grouped) => (ledger as any).ungroupImportEntry(tx, w.e, E.entry, eachAlone(E.rows, w.suspense), cleaned);

/** W ungroups E and holds its transaction open; L then ungroups E; W commits at L's lock or after L's reversed-read. L's outcome. */
async function race(E: Grouped): Promise<{ w: unknown; l: { ok: unknown } | { code: string; message: string }; held: 'lock' | 'read' | null }> {
  const orig = pg.Client.prototype.query;
  const wClients = new Set<unknown>();
  let phase: 'w' | 'l' = 'w';
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let wDone!: Promise<unknown>;
  let held: 'lock' | 'read' | null = null;
  const commitW = async () => { release(); await wDone.catch(() => {}); };
  pg.Client.prototype.query = function (this: unknown, ...a: any[]) {
    if (phase === 'w') { wClients.add(this); return orig.apply(this, a); }
    if (wClients.has(this) || held !== null || typeof a[a.length - 1] === 'function') return orig.apply(this, a);
    const text = textOf(a);
    if (LOCK.test(text)) { held = 'lock'; void commitW(); return orig.apply(this, a); }
    if (REVERSED_READ.test(text)) {
      held = 'read';
      return (async () => { const r = await orig.apply(this, a); await commitW(); return r; })();
    }
    return orig.apply(this, a);
  };
  try {
    let wReady!: () => void;
    const ready = new Promise<void>((r) => { wReady = r; });
    wDone = asUser(w.manager, async (_q, tx) => { const out = await ungroup(tx, E); wReady(); await gate; return out; });
    await ready;
    phase = 'l';
    const l = await asUser(w.manager, (_q, tx) => ungroup(tx, E)).then((ok) => ({ ok }), (e: any) => ({ code: String(e?.code), message: String(e?.message) }));
    return { w: await wDone, l, held };
  } finally {
    pg.Client.prototype.query = orig;
  }
}

describe('POLY-244 item 6: two ungroups of one entry at once', () => {
  it('the loser, which read E as not reversed while the winner was open, answers already_corrected; the winner\'s ungroup stands alone  [red if: the loser answers ungroup_groups (its drafts moved under it)]', async () => {
    const E = await grouped(w, [{ amount: '-10.25', payee: 'Corner Shop' }, { amount: '-11.25', payee: 'Fuel Stop' }]);
    const entriesBefore = count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`);
    const out = await race(E);
    expect(out.held, 'the test held L at its lock or after its reversed-read').not.toBeNull();
    expect((out.w as any).entries, 'the winner ungrouped E').toHaveLength(2);
    expect(out.l, 'the loser').toEqual({ code: 'already_corrected', message: 'this entry has already been corrected' });
    expect(count(db, `SELECT count(*) FROM public.journal_entry WHERE reverses_entry_id = '${E.entry}'`), 'one reversal of E').toBe(1);
    expect(count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${w.e}'`), 'the winner wrote a reversal and two entries; the loser nothing').toBe(entriesBefore + 3);
    expect(draftsOn(db, E.entry), 'no draft left on E').toEqual([]);
  }, 60_000);

  it('alone, an ungroup still succeeds, and a second one after it answers already_corrected  [red if: the fix refuses a first ungroup]', async () => {
    const E = await grouped(w, [{ amount: '-20.25', payee: 'Book Barn' }, { amount: '-21.25', payee: 'Corner Shop' }]);
    const first = await asUser(w.manager, (_q, tx) => ungroup(tx, E));
    expect((first as any).entries).toHaveLength(2);
    const second = await asUser(w.manager, (_q, tx) => ungroup(tx, E)).then(() => null, (e: any) => ({ code: e?.code, message: e?.message }));
    expect(second).toEqual({ code: 'already_corrected', message: 'this entry has already been corrected' });
  }, 60_000);
});
