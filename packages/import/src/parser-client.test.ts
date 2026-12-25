// POLY-196 (ruling.md §5 parser-client.ts, §2; Addendum 3; security-conditions.md @ 6b0bcd02b SC6): the worker's side of the socket. The
// answer is a stream of frames: a head {v, id, ok: true} (or {v, id, ok: false, code}, which ends it), one frame per row, then
// {v, id, end: true, rows: n}. requestRows maps every way an exchange can go wrong to one ImportFailureCode; it enforces its own caps frame by
// frame (the server sits in the untrusted container), and one total deadline from connect to EOF, never reset per frame. Byte-exact cases
// use a raw server written here, so the worker's caps stand alone. Deadlines are injected small (never the 10 s constant). Titles end [red if: ...].
// ASSUMED: @poly/parse exports the limits from its root. The behaviours (silent, dribble, forever, crash, busy) are played by a raw server here, so
// this package's tests need no @poly/parse/testing subpath (layers.json would have to allow it to shipped code too); tests/db uses startFakeParser.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { PARSER_ANSWER_MAX_BYTES, PARSER_INPUT_MAX_BYTES, PARSER_ROW_MAX_BYTES, PARSER_ROWS_MAX } from '@poly/parse';
import { requestRows, socketTransport } from './parser-client.ts';
import { gateFile, socketRefusal } from '../../../tests/db/helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only

const dir = mkdtempSync(join(tmpdir(), 'poly196-client-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
const sock = () => join(dir, `s${n++}.sock`);
const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => { while (closers.length) await closers.pop()!(); });

const INPUT = { format: 'fake-rows/1' as const, bytes: new TextEncoder().encode('{"x":1}\n') };
const ROW = { providerAccountRef: 'a', postedDate: '2026-01-01', amount: '1', currency: 'USD', payee: 'p', memo: '', providerTxnId: null, payload: {} };
const be32 = (k: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(k); return b; };
const frame = (b: Buffer | string) => { const x = Buffer.isBuffer(b) ? b : Buffer.from(b); return Buffer.concat([be32(x.length), x]); };

/** Reads the request's two frames from a socket. */
function readRequest(c: Socket): Promise<{ header: any; body: Buffer }> {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const frames: Buffer[] = [];
    c.on('data', (d: Buffer) => {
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
const j = (o: unknown) => frame(JSON.stringify(o));
/** A whole good answer: head, one frame per row, end. */
const stream = (id: string, rows: unknown[], end: number = rows.length) => Buffer.concat([j({ v: 1, id, ok: true }), ...rows.map(j), j({ v: 1, id, end: true, rows: end })]);
const ask = (path: string, deadline = 2_000, input = INPUT) => requestRows(socketTransport(path), input, deadline);
/** Writes `frames` one at a time every `ms`, never closing unless told. */
function drip(c: Socket, frames: Buffer[], ms: number, close = false) {
  let i = 0;
  const t = setInterval(() => {
    if (c.destroyed) return clearInterval(t);
    if (i >= frames.length) { clearInterval(t); if (close) c.end(); return; }
    c.write(frames[i++]!);
  }, ms);
  c.on('close', () => clearInterval(t));
}

describe.skipIf(gate.skip)('the request on the wire', () => {
  it('is a header frame { v: 1, id: uuid, kind: "transactions", format } then the body bytes exactly [red if: the body is re-encoded, or the header carries anything else]', async () => {
    const s = await raw((h) => stream(h.id, []));
    expect(await ask(s.path)).toEqual({ ok: true, rows: [] });
    const { header, body } = s.seen[0]!;
    expect(Object.keys(header).sort()).toEqual(['format', 'id', 'kind', 'v']);
    expect(header).toMatchObject({ v: 1, kind: 'transactions', format: 'fake-rows/1' });
    expect(header.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(body.equals(Buffer.from(INPUT.bytes))).toBe(true);
  });
  it('each request gets a fresh id [red if: the id is a constant, making the echo check worthless]', async () => {
    const s = await raw((h) => stream(h.id, []));
    await ask(s.path); await ask(s.path);
    expect(s.seen[0]!.header.id).not.toBe(s.seen[1]!.header.id);
  });
});

describe.skipIf(gate.skip)('a good answer', () => {
  it('head, rows, end: returns the rows unchecked (the writer checks them) [red if: the client drops or reshapes rows]', async () => {
    const s = await raw((h) => stream(h.id, [ROW, { odd: true }]));
    expect(await ask(s.path)).toEqual({ ok: true, rows: [ROW, { odd: true }] });
  });
  it('a row frame of exactly PARSER_ROW_MAX_BYTES is admitted [red if: the frame cap is exclusive]', async () => {
    const pad = (n: number) => { const base = JSON.stringify({ ...ROW, memo: '' }).length; return { ...ROW, memo: 'm'.repeat(n - base) }; };
    const r = pad(PARSER_ROW_MAX_BYTES);
    expect(JSON.stringify(r).length).toBe(PARSER_ROW_MAX_BYTES);
    const s = await raw((h) => stream(h.id, [r]));
    expect(await ask(s.path)).toEqual({ ok: true, rows: [r] });
  });
  it('exactly PARSER_ROWS_MAX rows pass [red if: the row cap moves]', async () => {
    const s = await raw((h) => stream(h.id, new Array(PARSER_ROWS_MAX).fill({})));
    const r = await ask(s.path, 10_000);
    expect(r.ok && r.rows.length).toBe(PARSER_ROWS_MAX);
  });
});

describe.skipIf(gate.skip)('caps as frames arrive (SC6): never at end', () => {
  it('a frame prefix of PARSER_ROW_MAX_BYTES + 1 is answer_too_large at once, its body never sent [red if: the body is read before the prefix check (it would wait for the deadline)]', async () => {
    const s = await raw((h, _b, c) => { c.write(j({ v: 1, id: h.id, ok: true })); c.write(be32(PARSER_ROW_MAX_BYTES + 1)); return null; });
    const t0 = Date.now();
    expect(await ask(s.path, 1_500)).toEqual({ ok: false, code: 'answer_too_large' });
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
  it('the 20,001st row is too_many_rows when it arrives, with no end ever sent [red if: the row cap is checked at end only (this would be parser_timeout)]', async () => {
    const s = await raw((h, _b, c) => { c.write(Buffer.concat([j({ v: 1, id: h.id, ok: true }), ...new Array(PARSER_ROWS_MAX + 1).fill(j({}))])); return null; });
    expect(await ask(s.path, 5_000)).toEqual({ ok: false, code: 'too_many_rows' });
  });
  it('a running total over PARSER_ANSWER_MAX_BYTES in small rows is answer_too_large when it passes, with no end [red if: the total is checked at end, or per frame only]', async () => {
    const big = j({ memo: 'm'.repeat(60_000) });
    const n = Math.ceil((PARSER_ANSWER_MAX_BYTES + 1) / big.length);
    expect(n, 'fewer rows than the row cap, so only the byte total can refuse').toBeLessThan(PARSER_ROWS_MAX);
    const s = await raw((h, _b, c) => { c.write(Buffer.concat([j({ v: 1, id: h.id, ok: true }), ...new Array(n).fill(big)])); return null; });
    expect(await ask(s.path, 5_000)).toEqual({ ok: false, code: 'answer_too_large' });
  });
});

describe.skipIf(gate.skip)('answer_invalid: the order and shape of frames (SC6)', () => {
  const CASES: [string, (id: string) => Buffer][] = [
    ['a row before the head', (id) => Buffer.concat([j(ROW), stream(id, [])])],
    ['a second head', (id) => Buffer.concat([j({ v: 1, id, ok: true }), stream(id, [])])],
    ['a frame after end', (id) => Buffer.concat([stream(id, [ROW]), j(ROW)])],
    ['a frame after a refusal frame', (id) => Buffer.concat([j({ v: 1, id, ok: true }), j(ROW), j({ v: 1, id, ok: false, code: 'parse_failed' }), j(ROW)])],
    ['end.rows above the rows counted', (id) => stream(id, [ROW], 2)],
    ['end.rows below the rows counted', (id) => stream(id, [ROW, ROW], 1)],
    ['a head whose id is not the request\'s', () => stream('00000000-0000-4000-8000-000000000000', [])],
    ['an end whose id is not the request\'s', (id) => Buffer.concat([j({ v: 1, id, ok: true }), j({ v: 1, id: '00000000-0000-4000-8000-000000000000', end: true, rows: 0 })])],
    ['a head with v 2', (id) => Buffer.concat([j({ v: 2, id, ok: true }), j({ v: 1, id, end: true, rows: 0 })])],
    ['an extra key on the head', (id) => Buffer.concat([j({ v: 1, id, ok: true, note: 'x' }), j({ v: 1, id, end: true, rows: 0 })])],
    ['an extra key on the end', (id) => Buffer.concat([j({ v: 1, id, ok: true }), j({ v: 1, id, end: true, rows: 0, note: 'x' })])],
    ['an extra key beside a refusal', (id) => j({ v: 1, id, ok: false, code: 'parse_failed', detail: 'parser text' })],
    ['an unknown refusal code', (id) => j({ v: 1, id, ok: false, code: 'nope' })],
    ['a row frame that is not JSON', (id) => Buffer.concat([j({ v: 1, id, ok: true }), frame('{"a":'), j({ v: 1, id, end: true, rows: 1 })])],
    ['invalid UTF-8 in a row frame', (id) => Buffer.concat([j({ v: 1, id, ok: true }), frame(Buffer.from([0x7b, 0x22, 0xc3, 0x28, 0x22, 0x3a, 0x31, 0x7d])), j({ v: 1, id, end: true, rows: 1 })])],
    ['end.rows not an integer', (id) => Buffer.concat([j({ v: 1, id, ok: true }), j({ v: 1, id, end: true, rows: '0' })])],
    ['a JSON array as the head', () => j([])],
  ];
  for (const [name, make] of CASES) {
    it(`${name} [red if: it is admitted, or reported as another code]`, async () => {
      const s = await raw((h) => make(h.id));
      expect(await ask(s.path)).toEqual({ ok: false, code: 'answer_invalid' });
    });
  }
  it('rows then a refusal frame: the refusal\'s code, and the rows are dropped [red if: the rows before the refusal are returned]', async () => {
    const s = await raw((h) => Buffer.concat([j({ v: 1, id: h.id, ok: true }), j(ROW), j(ROW), j({ v: 1, id: h.id, ok: false, code: 'parse_failed' })]));
    expect(await ask(s.path)).toEqual({ ok: false, code: 'parse_failed' });
  });
});

describe.skipIf(gate.skip)('the parser\'s own refusals map to the ruled codes', () => {
  const MAP: [string, string][] = [
    ['parse_failed', 'parse_failed'], ['unknown_format', 'parse_failed'], ['input_too_large', 'input_too_large'], ['frame_invalid', 'internal'],
    ['parser_busy', 'parser_unavailable'], ['parser_crashed', 'parser_crashed'], ['parser_timeout', 'parser_timeout'],
  ];
  for (const [from, to] of MAP) {
    it(`a refusal head ${from} → ${to} [red if: the mapping changes]`, async () => {
      const s = await raw((h) => j({ v: 1, id: h.id, ok: false, code: from }));
      expect(await ask(s.path)).toEqual({ ok: false, code: to });
    });
  }
});

describe.skipIf(gate.skip)('the input', () => {
  it('a body over PARSER_INPUT_MAX_BYTES is input_too_large without connecting [red if: the worker sends it and lets the parser refuse]', async () => {
    const s = await raw(() => null);
    const big = { format: 'fake-rows/1' as const, bytes: new Uint8Array(PARSER_INPUT_MAX_BYTES + 1) };
    expect(await requestRows(socketTransport(s.path), big, 1_000)).toEqual({ ok: false, code: 'input_too_large' });
    expect(s.connections()).toBe(0);
  });
  it('a body exactly at PARSER_INPUT_MAX_BYTES is sent', async () => {
    const s = await raw((h) => stream(h.id, []));
    const at = { format: 'fake-rows/1' as const, bytes: new Uint8Array(PARSER_INPUT_MAX_BYTES) };
    expect(await requestRows(socketTransport(s.path), at, 5_000)).toEqual({ ok: true, rows: [] });
    expect(s.seen[0]!.body.length).toBe(PARSER_INPUT_MAX_BYTES);
  });
});

describe.skipIf(gate.skip)('one total deadline, and a close before end (SC6)', () => {
  it('silent: parser_timeout at the injected deadline, not before and not long after [red if: no deadline]', async () => {
    const s = await raw(() => null);
    const t0 = Date.now();
    expect(await ask(s.path, 300)).toEqual({ ok: false, code: 'parser_timeout' });
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(280);
    expect(took).toBeLessThan(3_000);
  });
  it('silent after the head: parser_timeout [red if: the head stops the clock]', async () => {
    const s = await raw((h, _b, c) => { c.write(j({ v: 1, id: h.id, ok: true })); return null; });
    expect(await ask(s.path, 300)).toEqual({ ok: false, code: 'parser_timeout' });
  });
  it('dribble (one row every 200 ms, never end): parser_timeout on the TOTAL deadline [red if: the deadline resets per frame]', async () => {
    const s = await raw((h, _b, c) => { c.write(j({ v: 1, id: h.id, ok: true })); drip(c, new Array(100).fill(j(ROW)), 200); return null; });
    const t0 = Date.now();
    expect(await ask(s.path, 700)).toEqual({ ok: false, code: 'parser_timeout' });
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
  it('a whole answer dribbled past the deadline is parser_timeout, though every frame came in time [red if: the clock is per frame]', async () => {
    const s = await raw((h, _b, c) => { drip(c, [j({ v: 1, id: h.id, ok: true }), ...new Array(6).fill(j(ROW)), j({ v: 1, id: h.id, end: true, rows: 6 })], 150, true); return null; });
    expect(await ask(s.path, 600)).toEqual({ ok: false, code: 'parser_timeout' });
  });
  it('end, then the socket kept open: parser_timeout (the deadline runs to EOF after end) [red if: end alone completes the exchange while the parser holds the socket]', async () => {
    const s = await raw((h, _b, c) => { c.write(stream(h.id, [ROW])); return null; });
    expect(await ask(s.path, 400)).toEqual({ ok: false, code: 'parser_timeout' });
  });
  it('rows then a close before end: parser_crashed, every row dropped [red if: a close reads as complete]', async () => {
    const s = await raw((h, _b, c) => { c.end(Buffer.concat([j({ v: 1, id: h.id, ok: true }), j(ROW), j(ROW)])); return null; });
    expect(await ask(s.path, 2_000)).toEqual({ ok: false, code: 'parser_crashed' });
  });
  it('a close inside a frame: parser_crashed, at once [red if: a truncated frame waits for the deadline]', async () => {
    const s = await raw((h, _b, c) => { c.end(Buffer.concat([j({ v: 1, id: h.id, ok: true }), j(ROW).subarray(0, 9)])); return null; });
    const t0 = Date.now();
    expect(await ask(s.path, 2_000)).toEqual({ ok: false, code: 'parser_crashed' });
    expect(Date.now() - t0).toBeLessThan(1_500);
  });
  it('closed before any byte: parser_crashed [red if: an empty answer reads as no rows]', async () => {
    const s = await raw((_h, _b, c) => { c.destroy(); return null; });
    expect(await ask(s.path, 2_000)).toEqual({ ok: false, code: 'parser_crashed' });
  });
  it('the client holds at most one frame: memory bounded while rows stream to the cap [red if: the client buffers the socket]', async () => {
    const s = await raw((h, _b, c) => {
      c.write(j({ v: 1, id: h.id, ok: true }));
      const row = j({ memo: 'm'.repeat(60_000) });
      const pump = () => { while (!c.destroyed && c.write(row)); };
      c.on('drain', pump);
      pump();
      return null;
    });
    const before = process.memoryUsage().arrayBuffers + process.memoryUsage().heapUsed;
    const r = await ask(s.path, 3_000);
    expect(r).toEqual({ ok: false, code: 'answer_too_large' });
    const after = process.memoryUsage().arrayBuffers + process.memoryUsage().heapUsed;
    expect(after - before, 'wide margin: the rows kept are at most 16 MiB').toBeLessThan(64 * 1024 * 1024);
  });
});

describe.skipIf(gate.skip)('no parser', () => {
  it('a socket path that does not exist is parser_unavailable at once [red if: it throws, or waits for the deadline]', async () => {
    const t0 = Date.now();
    expect(await ask(join(dir, 'absent.sock'), 2_000)).toEqual({ ok: false, code: 'parser_unavailable' });
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
  it('a symlink to a live listener is parser_unavailable, and the listener sees no connection (SC6: lstat) [red if: the path is followed]', async () => {
    const s = await raw((h) => stream(h.id, []));
    const link = join(dir, `link${n++}.sock`);
    const { symlinkSync } = await import('node:fs');
    symlinkSync(s.path, link);
    expect(await ask(link)).toEqual({ ok: false, code: 'parser_unavailable' });
    expect(s.connections()).toBe(0);
    expect(await ask(s.path), 'control: the listener itself answers').toEqual({ ok: true, rows: [] });
  });
  it('a path where nothing listens (a stale file) is parser_unavailable [red if: only ENOENT is mapped]', async () => {
    const path = sock();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(path, '');
    expect(await ask(path, 2_000)).toEqual({ ok: false, code: 'parser_unavailable' });
  });
});
