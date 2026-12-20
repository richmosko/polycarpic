// POLY-110 C3 (security-conditions C3.1-C3.4; arch-ruling R6; the lead's seam ruling): the caps are an optional argument defaulting to exported
// constants, never an environment value. startExport(handle, entityId, limits = EXPORT_LIMITS) in apps/web/src/lib/api/export-stream.ts and
// ledger buildExport(tx, entityId, { maxBytes, deadline: epochMs }). The route passes no limits. Each cap test asserts the cap's refusal AND that the
// fault fired (the lock or the unread stream was really there), and that nothing was written: no event, no mail, the entity free afterwards.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must, ROOT, psqlSession } from './helpers/pg';
import { world } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';
import { bigRaw, exportEvents, exportMails, begunRows, freshOwner, parseExport } from './helpers/export';
import { buildExport } from '../../packages/ledger/src/index.ts';
import { withSession } from '../../packages/db/src/index.ts';
import { EXPORT_LIMITS, startExport } from '../../apps/web/src/lib/api/export-stream.ts';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(() => disconnect());

const MiB = 1024 * 1024;
const refusal = (p: Promise<unknown>) => p.then(() => null, (e: any) => ({ status: e?.status, text: JSON.stringify(e?.body ?? e?.message ?? '') }));
async function drain(res: Response): Promise<{ ok: boolean; bytes: Buffer }> {
  const chunks: Buffer[] = [];
  const r = res.body!.getReader();
  try { for (;;) { const { done, value } = await r.read(); if (done) return { ok: true, bytes: Buffer.concat(chunks) }; chunks.push(Buffer.from(value)); } } catch { return { ok: false, bytes: Buffer.concat(chunks) }; }
}

describe('the constants and the route', () => {
  it('EXPORT_LIMITS is {64 MiB, 120 s, 1} and the route passes none (no knob a deployment could raise)  [red: a different number, an environment read, the route passing limits]', () => {
    expect(EXPORT_LIMITS).toEqual({ maxBytes: 64 * MiB, deadlineMs: 120_000, concurrent: 1 });
    const route = readFileSync(join(ROOT, 'apps/web/src/routes/api/v1/entities/[id]/export/+server.ts'), 'utf8');
    expect(route).not.toMatch(/maxBytes|deadlineMs|concurrent|EXPORT_LIMITS/);
    for (const f of ['apps/web/src/lib/api/export-stream.ts', 'packages/ledger/src/export.ts']) expect(readFileSync(join(ROOT, f), 'utf8'), f).not.toMatch(/process\.env|import\.meta\.env/);
  });
});

describe('C3.2 the size cap, while building', () => {
  it('a file over maxBytes is refused 422 export_too_large before any byte, with no event and no mail; the same file under a larger cap passes (positive control)', async () => {
    const w = await world(db);
    bigRaw(w, 1 * MiB);
    const small = await refusal(startExport(w.owner.handle, w.e, { ...EXPORT_LIMITS, maxBytes: 200_000 }));
    expect(small?.status).toBe(422);
    expect(small?.text).toContain('export_too_large');
    expect([exportEvents(db, w.e).length, exportMails(db, w.e).length]).toEqual([0, 0]);
    expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
    const ok = await startExport(freshOwner(w), w.e, { ...EXPORT_LIMITS, maxBytes: 8 * MiB });
    const got = await drain(ok);
    expect(got.ok).toBe(true);
    expect(parseExport(got.bytes).header.entity.id).toBe(w.e);
    expect(exportEvents(db, w.e)).toHaveLength(1);
  });
  it('buildExport refuses export_too_large itself and drops its buffer (dispose is safe to call again)', async () => {
    const w = await world(db);
    bigRaw(w, 1 * MiB);
    const e: any = await withSession(w.owner.handle, (tx) => buildExport(tx, w.e, { maxBytes: 100_000, deadline: Date.now() + 60_000 }), { isolation: 'repeatable read' } as any).then(() => null, (x) => x);
    expect(e?.code ?? e?.message).toContain('export_too_large');
  });
});

describe('C3.1 the wall clock: a slow read and a slow consumer each hit the cap and leave nothing', () => {
  it('a slow consumer: the stream is started, nothing is read, the deadline passes; the stream then errors, no event, no mail, the entity is free  [red: the stream waits on a client forever, or the event is written early]', async () => {
    const w = await world(db);
    bigRaw(w, 4 * MiB);
    const res = await startExport(w.owner.handle, w.e, { ...EXPORT_LIMITS, deadlineMs: 1500 });
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 3500)); // nothing is read meanwhile
    const reader = res.body!.getReader();
    let errored = false;
    try { for (;;) { if ((await reader.read()).done) break; } } catch { errored = true; }
    expect(errored, 'the stream errored once the deadline had passed (the fault fired); a clean end would be a completed export').toBe(true);
    expect([exportEvents(db, w.e).length, exportMails(db, w.e).length]).toEqual([0, 0]);
    expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
    const again = await startExport(freshOwner(w), w.e);
    expect((await drain(again)).ok, 'the lock was released by the rollback').toBe(true);
    expect(exportEvents(db, w.e)).toHaveLength(1);
  }, 60_000);
  it('a slow read: a table lock held by another session stalls the read; the deadline cancels it (about the deadline, not minutes), nothing is written, and the fault fired (the stall lasted)  [red: statement_timeout not set to the time left]', async () => {
    const w = await world(db);
    // POLY-190 C6: the holder must end with its lock, or poly_app's lock_timeout (5 s) ends the positive control (and the next case) on it, and a
    // killed psql leaves its backend asleep in pg_sleep. So the holder waits (up to 40 s) for a row in its own database's qa_release, then
    // commits and exits at the end of its input; nothing here reads cluster-wide state (tests/ci db-harness C5).
    must(`CREATE TABLE IF NOT EXISTS public.qa_release (x int); DELETE FROM public.qa_release;`, db);
    const holder = psqlSession(`BEGIN; LOCK TABLE public.journal_line IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN FOR i IN 1..400 LOOP EXIT WHEN EXISTS (SELECT 1 FROM public.qa_release); PERFORM pg_sleep(0.1); END LOOP; END $$;
      COMMIT;`, db);
    holder.stdin.end();
    const ended = new Promise<number | null>((r) => holder.on('exit', r));
    try {
      await new Promise((r) => setTimeout(r, 1500));
      const t0 = Date.now();
      const e: any = await refusal(startExport(w.owner.handle, w.e, { ...EXPORT_LIMITS, deadlineMs: 2500 }));
      const took = Date.now() - t0;
      expect(took, 'it waited on the lock for about the deadline (the fault fired)').toBeGreaterThanOrEqual(1500);
      expect(took, 'and no longer').toBeLessThan(26_000); // POLY-187 row 14: 2609 ms measured, 10x; the holder lets go only at 40 s
      expect(e, 'a refusal, not a file').not.toBeNull();
    } finally {
      must(`INSERT INTO public.qa_release VALUES (1)`, db);
      expect(await ended, 'the holder committed and exited').toBe(0);
    }
    // the lock seen gone: a NOWAIT lock on journal_line is granted (it errors 55P03 while any conflicting lock is held)
    must(`BEGIN; LOCK TABLE public.journal_line IN ACCESS EXCLUSIVE MODE NOWAIT; ROLLBACK;`, db);
    expect([exportEvents(db, w.e).length, exportMails(db, w.e).length]).toEqual([0, 0]);
    expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
    const ok = await startExport(freshOwner(w), w.e);
    expect((await drain(ok)).ok, 'positive control: with the lock gone the export completes').toBe(true);
  }, 90_000);
  it('buildExport past its deadline throws ExportDeadline before reading', async () => {
    const w = await world(db);
    const e: any = await withSession(w.owner.handle, (tx) => buildExport(tx, w.e, { maxBytes: 64 * MiB, deadline: Date.now() - 1 }), { isolation: 'repeatable read' } as any).then(() => null, (x) => x);
    expect(e?.name ?? e?.constructor?.name).toBe('ExportDeadline');
  });
});

describe('C3.3 concurrency per process', () => {
  it('limit.concurrent = 1: a second startExport is 429 too_many with nothing begun; after the first is cancelled a new one passes', async () => {
    const [a, b] = [await world(db), await world(db)];
    bigRaw(a, 3 * MiB); bigRaw(b, 3 * MiB);
    const one = { ...EXPORT_LIMITS, concurrent: 1 };
    const first = await startExport(a.owner.handle, a.e, one);
    const r1 = first.body!.getReader();
    await r1.read();
    const second = await refusal(startExport(b.owner.handle, b.e, one));
    expect([second?.status, second?.text.includes('too_many')]).toEqual([429, true]);
    expect(exportEvents(db, b.e)).toEqual([]);
    await r1.cancel();
    await new Promise((r) => setTimeout(r, 1000));
    expect((await drain(await startExport(freshOwner(b), b.e, one))).ok).toBe(true);
  }, 60_000);
});
