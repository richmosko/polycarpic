// POLY-196 (ruling.md @ 954a64fd §5 parser-client.ts, §2): the worker's side of the socket. requestRows maps every way an exchange can go
// wrong to one ImportFailureCode; the deadline is total (connect to last byte), not an idle timer. Byte-exact cases use a raw server written
// here, behaviour cases too. Deadlines are injected small (never the 10 s constant). Titles end [red if: ...].
// Red today: parser-client.ts and packages/parse do not exist.
// ASSUMED: @poly/parse exports the limits from its root. The behaviours (silent, dribble, forever, crash, busy) are played by a raw server here, so
// this package's tests need no @poly/parse/testing subpath (layers.json would have to allow it to shipped code too); tests/db uses startFakeParser.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { PARSER_ANSWER_MAX_BYTES, PARSER_INPUT_MAX_BYTES, PARSER_ROWS_MAX } from '@poly/parse';
import { requestRows, socketTransport } from './parser-client.ts';

const dir = mkdtempSync(join(tmpdir(), 'poly196-client-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const sock = () => join(dir, `s${n++}.sock`);
const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => { while (closers.length) await closers.pop()!(); });

const INPUT = { format: 'fake-rows/1' as const, bytes: new TextEncoder().encode('{"format":"fake-rows/1","rows":[]}') };
const ROW = { providerAccountRef: 'a', postedDate: '2026-01-01', amount: '1', currency: 'USD', payee: 'p', memo: '', providerTxnId: null, payload: {} };
const be32 = (k: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(k); return b; };
const frame = (b: Buffer | string) => { const x = Buffer.isBuffer(b) ? b : Buffer.from(b); return Buffer.concat([be32(x.length), x]); };

/** Reads the request's two frames from a socket. */
function readRequest(c: Socket): Promise<{ header: any; body: Buffer }> {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const frames: Buffer[] = [];
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (frames.length < 2 && buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
        const len = buf.readUInt32BE(0);
        frames.push(buf.subarray(4, 4 + len));
        buf = buf.subarray(4 + len);
      }
      if (frames.length === 2) { c.removeAllListeners('data'); resolve({ header: JSON.parse(frames[0]!.toString('utf8')), body: frames[1]! }); }
    });
    c.on('error', reject);
  });
}
/** A raw server: `answer(header)` returns the bytes to write (already framed or not), or null to stay silent. */
async function raw(answer: (header: any, body: Buffer, c: Socket) => Buffer | null): Promise<{ path: string; seen: { header: any; body: Buffer }[]; connections: () => number }> {
  const path = sock();
  const seen: { header: any; body: Buffer }[] = [];
  let conns = 0;
  const live = new Set<Socket>();
  const srv: Server = createServer(async (c) => {
    conns++;
    live.add(c);
    c.on('close', () => live.delete(c));
    c.on('error', () => undefined);
    const req = await readRequest(c).catch(() => null);
    if (!req) return;
    seen.push(req);
    const out = answer(req.header, req.body, c);
    if (out) c.end(out);
  });
  await new Promise<void>((r) => srv.listen(path, r));
  closers.push(() => new Promise((r) => { for (const c of live) c.destroy(); srv.close(() => r(undefined)); }));
  return { path, seen, connections: () => conns };
}
const answerFrame = (o: unknown) => frame(JSON.stringify(o));
const ask = (path: string, deadline = 2_000, input = INPUT) => requestRows(socketTransport(path), input, deadline);

describe('the request on the wire', () => {
  it('is a header frame { v: 1, id: uuid, kind: "transactions", format } then the body bytes exactly [red if: the body is re-encoded, or the header carries anything else]', async () => {
    const s = await raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [] }));
    const r = await ask(s.path);
    expect(r).toEqual({ ok: true, rows: [] });
    expect(s.seen).toHaveLength(1);
    const { header, body } = s.seen[0]!;
    expect(Object.keys(header).sort()).toEqual(['format', 'id', 'kind', 'v']);
    expect(header).toMatchObject({ v: 1, kind: 'transactions', format: 'fake-rows/1' });
    expect(header.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(body.equals(Buffer.from(INPUT.bytes))).toBe(true);
  });
  it('each request gets a fresh id [red if: the id is a constant, making the echo check worthless]', async () => {
    const s = await raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [] }));
    await ask(s.path); await ask(s.path);
    expect(s.seen[0]!.header.id).not.toBe(s.seen[1]!.header.id);
  });
});

describe('a good answer', () => {
  it('returns the rows unchecked (the writer checks them) [red if: the client drops or reshapes rows]', async () => {
    const s = await raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [ROW, { odd: true }] }));
    expect(await ask(s.path)).toEqual({ ok: true, rows: [ROW, { odd: true }] });
  });
  it(`exactly PARSER_ROWS_MAX rows pass, one more is too_many_rows [red if: the row cap moves, or is not checked]`, async () => {
    const s = await raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: new Array(PARSER_ROWS_MAX).fill({}) }));
    const r = await ask(s.path);
    expect(r.ok && r.rows.length).toBe(PARSER_ROWS_MAX);
    const t = await raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: new Array(PARSER_ROWS_MAX + 1).fill({}) }));
    expect(await ask(t.path)).toEqual({ ok: false, code: 'too_many_rows' });
  });
});

describe('answer_invalid: what the worker cannot read', () => {
  const CASES: [string, (h: any) => Buffer][] = [
    ['an id that is not the request\'s', () => answerFrame({ v: 1, id: '00000000-0000-4000-8000-000000000000', ok: true, rows: [] })],
    ['v other than 1', (h) => answerFrame({ v: 2, id: h.id, ok: true, rows: [] })],
    ['rows that are not an array', (h) => answerFrame({ v: 1, id: h.id, ok: true, rows: { 0: ROW } })],
    ['not JSON', () => frame('{"v":1,')],
    ['invalid UTF-8 in the frame', (h) => frame(Buffer.concat([Buffer.from(`{"v":1,"id":"${h.id}","ok":true,"rows":["`), Buffer.from([0xc3, 0x28]), Buffer.from('"]}')]))],
    ['a frame that ends before its length (the parser closed early)', (h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [] }).subarray(0, 10)],
    ['an unknown refusal code', (h) => answerFrame({ v: 1, id: h.id, ok: false, code: 'nope' })],
    ['an extra key beside a good answer (SC6)', (h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [], note: 'x' })],
    ['an extra key beside a refusal (SC6)', (h) => answerFrame({ v: 1, id: h.id, ok: false, code: 'parse_failed', detail: 'parser text' })],
    ['a JSON array', () => answerFrame([])],
  ];
  for (const [name, make] of CASES) {
    it(`${name} [red if: it is admitted, or reported as another code]`, async () => {
      const s = await raw((h) => make(h));
      expect(await ask(s.path)).toEqual({ ok: false, code: 'answer_invalid' });
    });
  }
});

describe('the parser\'s own refusals map to the ruled codes', () => {
  const MAP: [string, string][] = [
    ['parse_failed', 'parse_failed'], ['unknown_format', 'parse_failed'], ['input_too_large', 'input_too_large'], ['frame_invalid', 'internal'],
    ['parser_busy', 'parser_unavailable'], ['parser_crashed', 'parser_crashed'], ['parser_timeout', 'parser_timeout'],
  ];
  for (const [from, to] of MAP) {
    it(`${from} → ${to} [red if: the mapping changes]`, async () => {
      const s = await raw((h) => answerFrame({ v: 1, id: h.id, ok: false, code: from }));
      expect(await ask(s.path)).toEqual({ ok: false, code: to });
    });
  }
});

describe('size: refused from the length prefix, before the body is read', () => {
  it('a prefix of PARSER_ANSWER_MAX_BYTES + 1 is answer_too_large at once, with no body ever sent [red if: the client waits for the body, so this ends as parser_timeout]', async () => {
    const s = await raw((_h, _b, c) => { c.write(be32(PARSER_ANSWER_MAX_BYTES + 1)); return null; });
    const t0 = Date.now();
    expect(await ask(s.path, 1_500)).toEqual({ ok: false, code: 'answer_too_large' });
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
  it('a prefix exactly at the cap is admitted: with no body it waits and ends as parser_timeout [red if: the cap is exclusive]', async () => {
    const s = await raw((_h, _b, c) => { c.write(be32(PARSER_ANSWER_MAX_BYTES)); return null; });
    expect(await ask(s.path, 300)).toEqual({ ok: false, code: 'parser_timeout' });
  });
  it('a body over PARSER_INPUT_MAX_BYTES is input_too_large without connecting [red if: the worker sends it and lets the parser refuse]', async () => {
    const s = await raw(() => null);
    const big = { format: 'fake-rows/1' as const, bytes: new Uint8Array(PARSER_INPUT_MAX_BYTES + 1) };
    expect(await requestRows(socketTransport(s.path), big, 1_000)).toEqual({ ok: false, code: 'input_too_large' });
    expect(s.connections()).toBe(0);
  });
  it('a body exactly at PARSER_INPUT_MAX_BYTES is sent', async () => {
    const s = await raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [] }));
    const at = { format: 'fake-rows/1' as const, bytes: new Uint8Array(PARSER_INPUT_MAX_BYTES) };
    expect(await requestRows(socketTransport(s.path), at, 5_000)).toEqual({ ok: true, rows: [] });
    expect(s.seen[0]!.body.length).toBe(PARSER_INPUT_MAX_BYTES);
  });
});

describe('a misbehaving parser', () => {
  const rowsServer = () => raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [ROW] }));
  it('a well-behaved one returns the rows [red if: the client loses them]', async () => {
    expect(await ask((await rowsServer()).path)).toEqual({ ok: true, rows: [ROW] });
  });
  it('silent: parser_timeout at the injected deadline, not before and not long after [red if: no deadline]', async () => {
    const s = await raw(() => null);
    const t0 = Date.now();
    expect(await ask(s.path, 300)).toEqual({ ok: false, code: 'parser_timeout' });
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(280);
    expect(took).toBeLessThan(3_000);
  });
  it('dribble (one byte every 50 ms of a valid answer that would take seconds): parser_timeout on the TOTAL deadline [red if: the deadline resets on each byte (slowloris)]', async () => {
    const s = await raw((h, _b, c) => {
      const all = answerFrame({ v: 1, id: h.id, ok: true, rows: new Array(50).fill(ROW) });
      let i = 0;
      const t = setInterval(() => { if (c.destroyed || i >= all.length) { clearInterval(t); return; } c.write(all.subarray(i, i + 1)); i++; }, 50);
      c.on('close', () => clearInterval(t));
      return null;
    });
    const t0 = Date.now();
    expect(await ask(s.path, 400)).toEqual({ ok: false, code: 'parser_timeout' });
    expect(Date.now() - t0).toBeLessThan(3_000);
  });
  it('forever (a prefix at the cap, then bytes without end): parser_timeout, and the client\'s memory stays bounded [red if: the client buffers past the frame]', async () => {
    const s = await raw((_h, _b, c) => {
      c.write(be32(PARSER_ANSWER_MAX_BYTES));
      const chunk = Buffer.alloc(64 * 1024, 0x20);
      const pump = () => { while (!c.destroyed && c.write(chunk)); };
      c.on('drain', pump);
      pump();
      return null;
    });
    const before = process.memoryUsage().arrayBuffers + process.memoryUsage().heapUsed;
    const r = await ask(s.path, 1_000);
    expect(r.ok).toBe(false);
    expect(['answer_invalid', 'parser_timeout']).toContain((r as { code: string }).code);
    const after = process.memoryUsage().arrayBuffers + process.memoryUsage().heapUsed;
    expect(after - before, 'wide margin: one frame is at most 16 MiB').toBeLessThan(64 * 1024 * 1024);
  });
  it('crash (socket closed mid-answer): answer_invalid, at once [red if: a truncated answer resolves, or waits for the deadline]', async () => {
    const s = await raw((h, _b, c) => { c.write(answerFrame({ v: 1, id: h.id, ok: true, rows: [ROW] }).subarray(0, 12)); c.destroy(); return null; });
    const t0 = Date.now();
    expect(await ask(s.path, 2_000)).toEqual({ ok: false, code: 'answer_invalid' });
    expect(Date.now() - t0).toBeLessThan(1_500);
  });
  it('closed before any byte: parser_crashed (the server died; Addendum 1 d) [red if: an empty answer reads as no rows]', async () => {
    const s = await raw((_h, _b, c) => { c.destroy(); return null; });
    expect(await ask(s.path, 2_000)).toEqual({ ok: false, code: 'parser_crashed' });
  });
});

describe('no parser', () => {
  it('a socket path that does not exist is parser_unavailable at once [red if: it throws, or waits for the deadline]', async () => {
    const t0 = Date.now();
    expect(await ask(join(dir, 'absent.sock'), 2_000)).toEqual({ ok: false, code: 'parser_unavailable' });
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
  it('a symlink to a live listener is parser_unavailable, and the listener sees no connection (SC6: lstat) [red if: the path is followed]', async () => {
    const s = await raw((h) => answerFrame({ v: 1, id: h.id, ok: true, rows: [] }));
    const link = join(dir, `link${n++}.sock`);
    const { symlinkSync } = await import('node:fs');
    symlinkSync(s.path, link);
    expect(await ask(link)).toEqual({ ok: false, code: 'parser_unavailable' });
    expect(s.connections()).toBe(0);
    expect(await ask(s.path), 'control: the listener itself answers').toEqual({ ok: true, rows: [] });
  });
  it('a path where nothing listens (a stale file) is parser_unavailable [red if: only ENOENT is mapped]', async () => {
    const path = sock();
    const srv = createServer();
    await new Promise<void>((r) => srv.listen(path, r));
    // node unlinks the socket on close; a plain file in its place gives the same refusal (ECONNREFUSED on Linux, ENOTSOCK/ECONNREFUSED on macOS).
    await new Promise((r) => srv.close(r));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path, '');
    expect(await ask(path, 2_000)).toEqual({ ok: false, code: 'parser_unavailable' });
  });
});
