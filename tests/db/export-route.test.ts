// POLY-110 R2, R6 (arch-ruling.md with Addenda 1 and 2; security-conditions S1, S2, S5-S8, S10, S11, S14-S16, S26, S28-S30, A4, A7, C3; review RV2, RV3):
// POST /api/v1/entities/[id]/export through the real hooks and a real database as poly_app. Texts are the ruling's, from helpers/export.ts.
// The file response carries NO Content-Length (Addendum 1 RV2): its end is sent only after complete_export and COMMIT.
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const sunk = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock('../../packages/config/src/log.ts', async (orig) => {
  const m: any = await orig();
  return { ...m, createLogger: (o: any) => m.createLogger({ ...o, stream: new Writable({ write(c, _e, cb) { sunk.lines.push(String(c)); cb(); } }) }) };
});

import { cloneMigrated } from './helpers/api';
import { must as sql } from './helpers/sql';
import { sessionWithHandle } from './helpers/handle';
import { lockOnly, sharedEntity, type Shared } from './helpers/locked';
import { exportHeaders } from '../../apps/web/src/lib/api/export-stream.ts';
import { world, type World } from './helpers/posting';
import { api, connect, disconnect, refusal, refused, signedIn } from './helpers/web-api';
import {
  CAPS, EXPORT_TABLES, SAFE_NAME, WEB, begunRows, bigRaw, exportEvents, exportMails, exportPath, eventually, exportWorld, fileNameRe, freshOwner, parseExport, postExport,
  rowsOfFile, sessionAged, sha256hex, storedHead, writeSeq, type ExportWorld,
} from './helpers/export';

let db: string;
let x: ExportWorld;
let locked: Shared;
beforeAll(async () => { db = cloneMigrated(); connect(db); x = await exportWorld(db); locked = await sharedEntity(db); });
afterAll(() => disconnect());

const one = (s: string): string => sql(s, db).rows[0]![0]!;
const log = () => sunk.lines.join('');
/** Read a streamed response to its end; `ok: false` when the stream errors before a clean end. */
async function drain(res: Response): Promise<{ ok: boolean; bytes: Buffer }> {
  const chunks: Buffer[] = [];
  const r = res.body!.getReader();
  try { for (;;) { const { done, value } = await r.read(); if (done) return { ok: true, bytes: Buffer.concat(chunks) }; chunks.push(Buffer.from(value)); } } catch { return { ok: false, bytes: Buffer.concat(chunks) }; }
}
const start = (e: string, handle: string) => api('POST', exportPath(e), { handle, body: {}, stream: true });

describe('S10 the response  [red: a GET handler, no-store dropped, the entity name in the file name, a Content-Length]', () => {
  it('GET answers 405 and starts nothing', async () => {
    const before = exportEvents(db, x.w.e).length;
    const a = await api('GET', exportPath(x.w.e), { handle: x.w.owner.handle });
    expect(a.status).toBe(405);
    expect(exportEvents(db, x.w.e)).toHaveLength(before);
  });
  it('a stepped-up owner gets 200 with the ruled headers and a file name from the entity id and a UTC time only', async () => {
    const a = await postExport(x.w.e, freshOwner(x.w));
    expect(a.status, a.text.slice(0, 200)).toBe(200);
    const h = a.headers;
    const m = /^attachment; filename="([^"]+)"$/.exec(h.get('content-disposition') ?? '');
    expect(m, h.get('content-disposition') ?? 'no content-disposition').not.toBeNull();
    expect(m![1]).toMatch(fileNameRe(x.w.e));
    expect(m![1]).toMatch(SAFE_NAME);
    expect(m![1].length).toBe(70);
    expect(h.get('content-type')).toBe('application/x-ndjson');
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('cache-control')).toBe('no-store');
    expect(h.get('referrer-policy')).toBe('no-referrer');
    expect(h.get('content-length'), 'RV2: chunked, so its end comes only after COMMIT').toBeNull();
    const name = one(`SELECT name FROM public.entity WHERE id = '${x.w.e}'`);
    expect(h.get('content-disposition')).not.toContain(name);
  });
  it('the route needs the origin check: a POST from another origin is refused and writes nothing', async () => {
    const before = exportEvents(db, x.w.e).length;
    const a = await api('POST', exportPath(x.w.e), { handle: freshOwner(x.w), body: {}, headers: { origin: 'https://evil.example' } });
    expect(a.status).toBeGreaterThanOrEqual(400);
    expect(a.status).toBeLessThan(500);
    expect(exportEvents(db, x.w.e).length, 'no event from the refused request').toBe(before);
  });
});

describe('S1 / S2 / S5 who may export, as web answers it', () => {
  const bodyOf = (a: { status: number; text: string; headers: Headers }) => `${a.status}|${a.text}|${a.headers.get('cache-control')}|${a.headers.get('content-type')}`;
  it('a stepped-up viewer, manager, non-member and an unknown id get BYTE-IDENTICAL 404 not_found bodies  [red: a viewer answered 403, role check removed]', async () => {
    const before = exportEvents(db, x.w.e).length;
    const answers = [];
    for (const who of [x.w.viewer, x.w.manager, x.w.outsider]) answers.push(await postExport(x.w.e, sessionWithHandle(db, who.id, { fresh: true }).handle));
    answers.push(await postExport(crypto.randomUUID(), x.w.owner.handle));
    for (const a of answers) expect(refusal(a)).toEqual(refused(WEB.notFound.status, WEB.notFound.code));
    expect(new Set(answers.map(bodyOf)).size, 'one body for all four').toBe(1);
  });
  it('a viewer or manager with no step-up, and an owner with none, get 403 step_up_required; a 301 s stamp too; a locked owner gets 404 whether stepped up or not', async () => {
    const before = exportEvents(db, x.w.e).length;
    // the limit is 2 a minute per account: the owner cases use accounts of their own (seated owners of the same entity)
    const owner = (name: string) => { const u = signedIn(db, { name }); sql(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${x.w.e}', '${u.id}', 'owner')`, db); return u; };
    const noStepUp = owner('Owner no step-up');
    for (const who of [x.w.viewer, x.w.manager, noStepUp]) expect(refusal(await postExport(x.w.e, sessionWithHandle(db, who.id).handle)), who.name).toEqual(refused(WEB.stepUp.status, WEB.stepUp.code));
    expect(refusal(await postExport(x.w.e, sessionAged(db, owner('Owner 301 s'), 301)))).toEqual(refused(403, 'step_up_required'));
    lockOnly(db, locked.locked.owner.id);
    for (const fresh of [true, false]) expect(refusal(await postExport(locked.entity, sessionWithHandle(db, locked.locked.owner.id, fresh ? { fresh: true } : {}).handle)), `locked, stepped up ${fresh}`).toEqual(refused(404, 'not_found'));
    expect(exportEvents(db, x.w.e)).toHaveLength(before);
  });
});

describe('S14 / S16 / A4 the receipt: the event\'s sha256 is the hash of the bytes the client received', () => {
  it('one event with sha256 = SHA-256 of the received bytes, bytes = their length, marker = the header\'s, head = the header\'s; one mail per owner  [red: an event with the SHA-256 of nothing]', async () => {
    const w = await world(db);
    const handle = w.owner.handle;
    const a = await postExport(w.e, handle);
    expect(a.status, a.text.slice(0, 200)).toBe(200);
    const bytes = Buffer.from(a.text, 'utf8');
    const file = parseExport(bytes);
    const ev = exportEvents(db, w.e);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.payload).toMatchObject({ sha256: sha256hex(bytes), bytes: bytes.length, format_version: 1, head: file.header.head });
    expect(String(ev[0]!.payload.marker)).toBe(file.header.marker);
    expect(file.header.marker).toBe(writeSeq(db, w.e));
    expect(exportMails(db, w.e).map((m) => m.user_id)).toEqual([w.owner.id]);
  });
});

describe('S6 / S7 / S8 / S26 what the file holds and does not hold', () => {
  let file: ReturnType<typeof parseExport>;
  beforeAll(async () => {
    const a = await postExport(x.w.e, freshOwner(x.w));
    expect(a.status, a.text.slice(0, 200)).toBe(200);
    file = parseExport(Buffer.from(a.text, 'utf8'));
  });
  it('the header: format, version, entity, the 14 tables, counts that equal the rows, rows = sum, at most 4 KiB  [red: counts typed by hand]', () => {
    const h = file.header;
    expect([h.format, h.format_version, h.entity.id]).toEqual(['polycarpic.export', 1, x.w.e]);
    expect(Buffer.byteLength(file.headerLine)).toBeLessThanOrEqual(CAPS.headerBytes);
    expect([...h.tables].sort()).toEqual([...EXPORT_TABLES].sort());
    for (const t of h.tables) expect(h.counts[t], t).toBe(file.tables.get(t)!.rows.length);
    expect(h.rows).toBe(Object.values(h.counts).reduce((a, b) => a + b, 0));
    expect(h.exported_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(h.head).toEqual(storedHead(db, x.w.e));
  });
  it('S26: every one of the 14 tables holds at least one row for the entity (a table RLS hides would count 0)  [red: a table whose policy admits the owner no row]', () => {
    for (const t of EXPORT_TABLES) expect(file.header.counts[t], `${t} has rows in the fixture`).toBeGreaterThanOrEqual(1);
  });
  it('S6: not one row of the owner\'s other entity B, nor an id that exists only under B, nor B\'s id  [red: the entity_id filter removed from one table]', () => {
    const hay = file.bytes.toString('utf8');
    expect(hay).not.toContain(x.b.e);
    for (const t of EXPORT_TABLES) {
      if (sql(`SELECT count(*) FROM pg_attribute WHERE attrelid = '${t}'::regclass AND attname = 'id' AND NOT attisdropped`, db).rows[0]![0] === '0') continue; // entity_journal_counter, journal_chain: keyed by entity_id / number, covered by the entity_id check below
      const ids = sql(`SELECT id::text FROM ${t} WHERE entity_id = '${x.b.e}'`, db).rows.map((r) => r[0]!).filter((id) => id !== x.b.e);
      for (const id of ids) expect(hay.includes(id), `${t} row ${id} of entity B`).toBe(false);
    }
    for (const t of EXPORT_TABLES) for (const r of rowsOfFile(file, t)) if ('entity_id' in r) expect(r.entity_id, t).toBe(x.w.e);
  });
  it('S7: no forbidden column reaches the bytes (invitee email, notification payload, audit text, sealed columns), and the positive control strings are there', () => {
    const hay = file.bytes.toString('utf8');
    for (const c of x.canaries) expect(hay.includes(c), `canary ${c}`).toBe(false);
    for (const p of x.present) expect(hay.includes(p), `present: ${p}`).toBe(true);
    for (const t of ['public.audit_event', 'public.membership', 'public.invitation', 'public.notification', 'app.job_grant', 'app.entity_write_seq']) expect(file.tables.has(t), t).toBe(false);
    expect(hay).not.toContain('@qa.test'); // no member email (user table is never read)
    const pc = file.tables.get('public.provider_connection')!.columns;
    for (const c of ['enc', 'ciphertext', 'key_id']) expect(pc).not.toContain(c);
  });
  it('the file is UTF-8, LF, no BOM, no trailer: every line after the header is a table line or a row line (parseExport asserts the rest)', () => {
    for (const l of file.lines.slice(1)) expect(/^\{"(table|t)":/.test(l), l.slice(0, 40)).toBe(true);
  });
});

describe('RV3.1 entity.name in the header is a label: cut to 128 code points, header at most 4 KiB for any stored name', () => {
  it('a 10,000-character name of characters that need \\u escapes gives a header <= 4096 bytes and the name cut with …', async () => {
    const w = await world(db);
    sql(`UPDATE public.entity SET name = repeat(chr(1), 10000) WHERE id = '${w.e}'`, db);
    expect(one(`SELECT char_length(name) FROM public.entity WHERE id = '${w.e}'`)).toBe('10000');
    const a = await postExport(w.e, w.owner.handle);
    expect(a.status, a.text.slice(0, 200)).toBe(200);
    const file = parseExport(Buffer.from(a.text, 'utf8'));
    expect(Buffer.byteLength(file.headerLine)).toBeLessThanOrEqual(CAPS.headerBytes);
    expect([...file.header.entity.name].length).toBe(129);
    expect(file.header.entity.name.endsWith('…')).toBe(true);
  });
});

describe('S16 / RV2 / C3: completed means the last byte was handed over and COMMIT returned', () => {
  it('a client that cancels after the first chunk of a >= 4 MiB file leaves no event and no mail, releases the entity, and a later export succeeds  [red: the event written before the stream ends]', async () => {
    const w = await world(db);
    bigRaw(w, 5 * 1024 * 1024);
    const res = await start(w.e, w.owner.handle);
    expect(res.status).toBe(200);
    const reader = res.response!.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    await reader.cancel();
    await new Promise((r) => setTimeout(r, 1500));
    expect([exportEvents(db, w.e).length, exportMails(db, w.e).length], 'nothing after a cancelled download').toEqual([0, 0]);
    expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
    const again = await postExport(w.e, freshOwner(w));
    expect(again.status, 'the entity lock was released: rolled back, not left open').toBe(200);
    expect(exportEvents(db, w.e)).toHaveLength(1);
  });
  it('RV2: complete_export failing after the last chunk errors the stream (the client does not see a clean download) and leaves no event  [fault: a trigger refuses the event; positive control: without it the same export completes]', async () => {
    const w = await world(db);
    bigRaw(w, 1024 * 1024);
    sql(`CREATE FUNCTION public.qa_refuse_export() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'qa fault' USING ERRCODE = 'XX001'; END $$;
         CREATE TRIGGER qa_refuse_export BEFORE INSERT ON public.audit_event FOR EACH ROW WHEN (NEW.kind = 'export.completed' AND NEW.entity_id = '${w.e}') EXECUTE FUNCTION public.qa_refuse_export()`, db);
    try {
      sunk.lines.length = 0;
      const res = await start(w.e, w.owner.handle);
      const got = res.status === 200 ? await drain(res.response!) : { ok: false, bytes: Buffer.alloc(0) };
      expect(got.ok, 'the stream ended in an error, not cleanly').toBe(false);
      expect(exportEvents(db, w.e), 'no event').toEqual([]);
      expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
      expect(exportMails(db, w.e), 'no mail').toEqual([]);
      await eventually(() => log().includes('XX001'), 'the failure is logged with its SQLSTATE (export.failed)').catch((e) => { throw new Error(`${e.message}; the log held: ${log().slice(-900)}`); }); // logged after the stream errors
      expect(log(), 'the fault fired and was logged').toContain('export.failed');
    } finally { sql(`DROP TRIGGER qa_refuse_export ON public.audit_event; DROP FUNCTION public.qa_refuse_export()`, db); }
    const ok = await postExport(w.e, freshOwner(w));
    expect(ok.status, 'positive control: without the fault the export completes').toBe(200);
    expect(exportEvents(db, w.e)).toHaveLength(1);
  });
});

describe('I3 a thrown error after begin_export', () => {
  it('a read that fails after begin_export answers 500, writes no event, no mail and leaves no export_begun row; the fault is shown to have fired  [fault: poly_app loses SELECT on public.rule; positive control: with it back the export completes]', async () => {
    const w = await world(db);
    sql(`REVOKE SELECT ON public.rule FROM poly_app`, db);
    try {
      expect(sql(`SELECT has_table_privilege('poly_app', 'public.rule', 'SELECT')::text`, db).rows[0]![0], 'the fault is in place').toBe('false');
      sunk.lines.length = 0;
      const res = await postExport(w.e, freshOwner(w));
      expect(res.status).toBe(500);
      expect(log(), 'the thrown error is the revoked read (42501) and was logged').toContain('42501');
      expect([exportEvents(db, w.e).length, exportMails(db, w.e).length], 'no event, no mail').toEqual([0, 0]);
      expect(begunRows(db), 'no export_begun row survives').toBe(0);
    } finally { sql(`GRANT SELECT ON public.rule TO poly_app`, db); }
    const ok = await postExport(w.e, freshOwner(w));
    expect(ok.status, 'positive control: with the privilege back the export completes').toBe(200);
    expect(exportEvents(db, w.e)).toHaveLength(1);
  });
});

describe('C3 caps and the per-process limit', () => {
  it('a file over the 64 MiB buffer cap is refused 422 export_too_large before any byte, with no event and no mail; the entity is free afterwards', async () => {
    const w = await world(db);
    bigRaw(w, CAPS.bufferBytes + 4 * 1024 * 1024);
    const a = await postExport(w.e, w.owner.handle);
    expect(refusal(a)).toEqual(refused(WEB.tooBig.status, WEB.tooBig.code));
    expect([exportEvents(db, w.e).length, exportMails(db, w.e).length]).toEqual([0, 0]);
    expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
    sql(`DELETE FROM public.raw_transaction_payload WHERE entity_id = '${w.e}' AND raw_transaction_id IN (SELECT id FROM public.raw_transaction WHERE payee = 'big' AND entity_id = '${w.e}')`, db);
    expect((await postExport(w.e, freshOwner(w))).status, 'after the cap the lock is free').toBe(200);
  }, 120_000);
  it('a third concurrent export in one web process is 429 too_many with nothing begun; after one ends a new one passes  [limit 2, unmeasured]', async () => {
    const ws: World[] = [];
    for (let i = 0; i < 3; i++) { const w = await world(db); bigRaw(w, 3 * 1024 * 1024); ws.push(w); }
    const a = await start(ws[0]!.e, ws[0]!.owner.handle);
    const b = await start(ws[1]!.e, ws[1]!.owner.handle);
    const ra = a.response!.body!.getReader();
    const rb = b.response!.body!.getReader();
    await ra.read(); await rb.read();
    const c = await start(ws[2]!.e, ws[2]!.owner.handle);
    expect(c.status).toBe(429);
    expect(await new Response(c.response!.body).json()).toEqual({ code: 'too_many' });
    expect(exportEvents(db, ws[2]!.e).length, 'nothing begun for the refused one').toBe(0);
    expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
    await ra.cancel();
    await new Promise((r) => setTimeout(r, 1000));
    const d = await postExport(ws[2]!.e, freshOwner(ws[2]!));
    expect(d.status, 'a slot is free again').toBe(200);
    await rb.cancel();
  }, 120_000);
  it('a second export of the same entity while one streams is 429 too_many (A7, 55P03 mapped), with nothing written by it', async () => {
    const w = await world(db);
    bigRaw(w, 3 * 1024 * 1024);
    const second = freshOwner(w); // seated BEFORE the first export starts: a membership insert waits on the entity lock an open export holds
    const a = await start(w.e, w.owner.handle);
    const ra = a.response!.body!.getReader();
    await ra.read();
    const b = await postExport(w.e, second);
    expect(refusal(b)).toEqual(refused(WEB.tooMany.status, WEB.tooMany.code));
    await ra.cancel();
    expect(exportEvents(db, w.e)).toEqual([]);
    expect(begunRows(db), 'I3: no export_begun row survives').toBe(0);
  }, 60_000);
  it('S28: the third export by one account inside a minute is 429 too_many (2 per account per minute)', async () => {
    const w = await world(db);
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 20_000) await new Promise((r) => setTimeout(r, left + 100));
    expect([(await postExport(w.e, w.owner.handle)).status, (await postExport(w.e, w.owner.handle)).status]).toEqual([200, 200]);
    expect(refusal(await postExport(w.e, w.owner.handle))).toEqual(refused(WEB.tooMany.status, WEB.tooMany.code));
  }, 120_000);
  // C3.1's 120 s cap (slow read, slow consumer) and the buffer cap with small limits are in export-caps.test.ts (startExport's optional limits).
});

describe('S11 / S30 nothing on disk, nothing in the logs', () => {
  it('during an export the process writes nothing under os.tmpdir() or the working directory  [positive control: a file created by the test is seen by the same listing]', async () => {
    const { readdirSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const list = (d: string) => new Set(readdirSync(d));
    const pre = [list(tmpdir()), list(process.cwd())];
    const w = await world(db);
    const a = await postExport(w.e, w.owner.handle);
    expect(a.status).toBe(200);
    const post = [list(tmpdir()), list(process.cwd())];
    // other workers share the temp dir: only a name that carries the export's entity id or a .jsonl suffix would be this process's file
    for (const [i, d] of [tmpdir(), process.cwd()].entries()) for (const n of post[i]!) if (!pre[i]!.has(n)) expect(/jsonl|export|ndjson/i.test(n) || n.includes(w.e), `${d}/${n}`).toBe(false);
    const probe = `${tmpdir()}/qa-export-control-${process.pid}.jsonl`;
    writeFileSync(probe, 'x');
    expect(list(tmpdir()).has(probe.split('/').pop()!), 'the control file is seen').toBe(true);
    rmSync(probe);
  });
  it('S30: one line for the export names the route, action and entity; no payee, memo, description, account name, entity name or file name appears in any line  [positive control: the line exists]', async () => {
    const w = await world(db);
    const canary = 'canary-log-' + w.e.slice(0, 6);
    sql(`UPDATE public.ledger_account SET name = '${canary} account' WHERE id = '${w.expenses}'`, db);
    const { raw } = await import('./helpers/posting');
    raw(w, { payee: `${canary} payee`, memo: `${canary} memo` });
    sunk.lines.length = 0;
    expect((await postExport(w.e, w.owner.handle)).status).toBe(200);
    const text = log();
    const mine = sunk.lines.filter((l) => l.includes(w.e));
    expect(mine.length, 'a log line names the entity').toBeGreaterThanOrEqual(1);
    expect(mine.join('')).toMatch(/export/);
    expect(text).not.toContain(canary);
    expect(text).not.toContain(one(`SELECT name FROM public.entity WHERE id = '${w.e}'`));
    expect(text).not.toMatch(/polycarpic-[0-9a-f-]{36}-\d{8}T/);
  });
});

describe('S10 the export route sets its own no-store (hooks.server.ts also sets one on API responses, which would hide the route losing it)', () => {
  it('exportHeaders carries cache-control no-store, referrer-policy no-referrer, nosniff, and no content-length  [red: no-store dropped from exportHeaders]', () => {
    const h = exportHeaders('polycarpic-x.jsonl');
    expect(h['cache-control']).toBe('no-store');
    expect(h['referrer-policy']).toBe('no-referrer');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(Object.keys(h).map((k) => k.toLowerCase())).not.toContain('content-length');
  });
});
