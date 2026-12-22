// POLY-196 (ruling.md @ 954a64fd §5 apps/parser, §1 C3/Q6/I7; Addendum 3; security-conditions.md @ 6b0bcd02b SC7, SC12): the parser service as the image runs it, `bin/polycarpic parser`, with a real
// child per request. No container: the container properties are tests/infra/image/parser-sandbox.test.ts. Titles end [red if: <wrong build>].
// Red today: bin/polycarpic has no `parser` word and apps/parser does not exist.
// Ruling Addendum 2 / seceng SC4, SC5, SC7, SC11: start refusal exits 78; residue exits 70; umask 0117 before listen; on start every entry of the
// socket dir is removed; serve(path, { childScript }) is the tests-only child. The process and SysV residue checks read /proc inside the
// container's PID namespace, so they are proven in tests/infra/image/parser-sandbox.test.ts; the directory check is proven here.
// Addendum 3: the server relays only; the answer is a stream of frames (head, one per row, end); fake-rows/1 is NDJSON; a ping is a head then
// end { rows: 0 }. The memory band (server flat across 1 and 8 MiB) and the child's OOM score are proven in the image job (they need cgroup and /proc).
// ASSUMED: one connection at a time (a second is parser_busy); serve(path, { childDeadlineMs })
// accepts an injected child deadline for tests; the server's per-connection read deadline is at most PARSER_REQUEST_DEADLINE_MS.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { gateFile, socketRefusal } from '../../../tests/db/helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only (one probe per file, never a child's exit code)

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const BIN = join(ROOT, 'bin', 'polycarpic');
const dir = mkdtempSync(join(tmpdir(), 'poly196-parser-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
/** Each server gets its own directory: on start the server removes every entry of the directory it listens in. */
const sockPath = () => join(mkdtempSync(join(dir, `d${n++}-`)), 'parser.sock');
const procs: ChildProcess[] = [];
afterEach(() => { while (procs.length) procs.pop()!.kill('SIGKILL'); });

const BASE_ENV = () => ({ PATH: process.env.PATH ?? '', HOME: dir, APP_ENV: 'development' });
const be32 = (k: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(k); return b; };
const frame = (b: Buffer | string) => { const x = Buffer.isBuffer(b) ? b : Buffer.from(b); return Buffer.concat([be32(x.length), x]); };
const ROW = { providerAccountRef: 'a-1', postedDate: '2026-01-15', amount: '-1.00', currency: 'USD', payee: 'P', memo: '', providerTxnId: null, payload: { k: 1 } };
const body = (rows: unknown[]) => rows.map((r) => JSON.stringify(r) + '\n').join('');

async function start(extraEnv: Record<string, string> = {}, path = sockPath()): Promise<{ path: string; proc: ChildProcess }> {
  const proc = spawn('sh', [BIN, 'parser'], { env: { ...BASE_ENV(), PARSER_SOCKET: path, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.push(proc);
  // Ready is the server's own parser.started line, printed after listen(): the socket file exists from bind(), before listen, and a connect
  // in that gap is refused (ECONNREFUSED on a loaded Linux runner, POLY-221).
  let out = '';
  proc.stdout!.on('data', (d: Buffer) => { out += d.toString('utf8'); });
  const t0 = Date.now();
  while (Date.now() - t0 < 10_000) {
    if (proc.exitCode !== null) throw new Error(`parser exited ${proc.exitCode}`);
    if (out.includes('"event":"parser.started"') && existsSync(path) && statSync(path).isSocket()) return { path, proc };
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('the parser did not listen within 10 s');
}

/** Sends raw bytes and reads every frame until the server closes (or `until` frames, then holds the socket). */
function exchange(path: string, bytes: Buffer, o: { until?: number } = {}): Promise<{ frames: any[]; sizes: number[]; closed: boolean; socket: Socket }> {
  return new Promise((resolve, reject) => {
    const c = connect(path);
    let buf = Buffer.alloc(0);
    const frames: any[] = [];
    const sizes: number[] = [];
    let done = false;
    const finish = (closed: boolean) => { if (!done) { done = true; resolve({ frames, sizes, closed, socket: c }); } };
    c.on('connect', () => { c.write(bytes); });
    c.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
        const len = buf.readUInt32BE(0);
        sizes.push(len);
        try { frames.push(JSON.parse(buf.subarray(4, 4 + len).toString('utf8'))); } catch { frames.push({ unreadable: len }); }
        buf = buf.subarray(4 + buf.readUInt32BE(0));
      }
      if (o.until !== undefined && frames.length >= o.until) finish(false);
    });
    c.on('close', () => finish(true));
    // the server may answer (a refusal) and close while the body is still being written: EPIPE then is the close, not a failure
    c.on('error', (e: NodeJS.ErrnoException) => (done ? undefined : frames.length > 0 || e.code === 'EPIPE' || e.code === 'ECONNRESET' ? finish(true) : reject(e)));
  });
}
/** The answer as head, rows and end; `answer` is the head when it is a refusal (which ends the answer). */
const shape = (f: any[]) => ({ head: f[0] ?? null, rows: f.slice(1, -1), end: f.length > 1 ? f[f.length - 1] : null, answer: f[0] ?? null });
const request = async (path: string, header: Record<string, unknown>, b: Buffer | string) => shape((await exchange(path, Buffer.concat([frame(JSON.stringify(header)), frame(b)]))).frames);
const okOf = (r: { head: any }) => r.head?.ok === true;
const tx = (id = randomUUID()) => ({ v: 1, id, kind: 'transactions', format: 'fake-rows/1' });

describe.skipIf(gate.skip)('start (§5: refuses a secret-bearing or unconfigured environment)', () => {
  const refuses = (env: Record<string, string>, needle: RegExp) => {
    const r = spawnSync('sh', [BIN, 'parser'], { env: { ...BASE_ENV(), ...env }, encoding: 'utf8', timeout: 10_000 });
    expect(r.status, r.stderr).toBe(78);
    expect(r.signal).toBeNull();
    expect(r.stderr + r.stdout).toMatch(needle);
  };
  it('without PARSER_SOCKET it exits 78 naming the variable [red if: it picks a default path]', () => refuses({}, /PARSER_SOCKET/));
  it('with any *_FILE variable it refuses, naming it [red if: a secret file path is tolerated]', () => refuses({ PARSER_SOCKET: sockPath(), DATABASE_PASSWORD_FILE: '/run/secrets/x' }, /DATABASE_PASSWORD_FILE/));
  it('with any DATABASE_* variable it refuses [red if: a database address is tolerated]', () => refuses({ PARSER_SOCKET: sockPath(), DATABASE_HOST: 'postgres' }, /DATABASE_HOST/));
  it('a plain environment starts and listens, with the socket 0660 [red if: the refusals also refuse the good case, or the mode is wider]', async () => {
    const { path } = await start();
    expect(statSync(path).mode & 0o777).toBe(0o660);
  });
  it('on start every other entry of the socket directory is removed (SC5 b) [red if: a file left by an earlier child survives a restart]', async () => {
    const p = sockPath();
    writeFileSync(join(dirname(p), 'left-behind'), 'x');
    await start({}, p);
    expect(readdirSync(dirname(p))).toEqual(['parser.sock']);
  });
  it('a stale file at the socket path is replaced [red if: a leftover socket stops the restart]', async () => {
    const p = sockPath();
    writeFileSync(p, 'stale');
    const { path } = await start({}, p);
    expect(statSync(path).isSocket()).toBe(true);
  });
});

describe.skipIf(gate.skip)('requests', () => {
  it('a fake-rows/1 request returns its rows with the request id [red if: the id is not echoed or rows change]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await request(path, tx(id), body([ROW, { ...ROW, providerTxnId: 'x' }]));
    expect(r.head).toEqual({ v: 1, id, ok: true });
    expect(r.rows).toEqual([ROW, { ...ROW, providerTxnId: 'x' }]);
    expect(r.end).toEqual({ v: 1, id, end: true, rows: 2 });
  });
  it('requests one after another are each answered (the server outlives each child) [red if: the server exits after one request]', async () => {
    const { path } = await start();
    for (let i = 0; i < 3; i++) expect(okOf(await request(path, tx(), body([ROW])))).toBe(true);
  });
  it('an unknown format is unknown_format [red if: it is parsed as fake-rows/1]', async () => {
    const { path } = await start();
    const id = randomUUID();
    expect((await request(path, { ...tx(id), format: 'ofx/2' }, body([]))).head).toEqual({ v: 1, id, ok: false, code: 'unknown_format' });
  });
  it('a body that does not parse is parse_failed [red if: a parse error crashes the server or is reported otherwise]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await request(path, tx(id), `${JSON.stringify(ROW)}\n{"a":\n`);
    expect(r.head, 'the head went out before the bad line').toEqual({ v: 1, id, ok: true });
    expect(r.end, 'the refusal frame ends the answer').toEqual({ v: 1, id, ok: false, code: 'parse_failed' });
    expect(okOf(await request(path, tx(), body([]))), 'and the next request is served').toBe(true);
  });
  it('one 8 MiB line with no newline is parse_failed (the line cap), not parser_crashed [red if: no line cap: the child grows to the input]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await request(path, tx(id), 'x'.repeat(8_388_608));
    expect([r.head, r.end].filter((x) => x?.ok === false)).toEqual([{ v: 1, id, ok: false, code: 'parse_failed' }]);
    expect(okOf(await request(path, tx(), body([ROW])))).toBe(true);
  }, 30_000);
  it('a body sent in small pieces is relayed whole: 20,000 rows answered [red if: the relay drops or reorders bytes]', async () => {
    const { path } = await start();
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ ...ROW, providerTxnId: `t${i}` }));
    const r = await request(path, tx(), body(rows));
    expect(r.rows.length).toBe(20_000);
    expect(r.rows[19_999]).toEqual(rows[19_999]);
    expect(r.end).toMatchObject({ end: true, rows: 20_000 });
  }, 60_000);
  it('the ping answer is a head then end with rows 0', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = shape((await exchange(path, frame(JSON.stringify({ v: 1, id, kind: 'ping' })))).frames);
    expect([r.head, r.end]).toEqual([{ v: 1, id, ok: true }, { v: 1, id, end: true, rows: 0 }]);
  });
  it('a header that is not JSON, or over 4,096 bytes, is frame_invalid [red if: the header cap is missing]', async () => {
    const { path } = await start();
    const a = await exchange(path, Buffer.concat([frame('{nope'), frame(body([]))]));
    expect(a.frames[0]).toMatchObject({ ok: false, code: 'frame_invalid' });
    const big = { ...tx(), pad: 'x'.repeat(4_100) };
    const b = await exchange(path, Buffer.concat([frame(JSON.stringify(big)), frame(body([]))]));
    expect(b.frames[0]).toMatchObject({ ok: false, code: 'frame_invalid' });
  });
  it('a body prefix over 8 MiB is input_too_large from the prefix alone, no body sent [red if: the server reads the body first]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await exchange(path, Buffer.concat([frame(JSON.stringify(tx(id))), be32(8_388_609)]));
    expect(r.frames).toEqual([{ v: 1, id, ok: false, code: 'input_too_large' }]);
  }, 5_000);
  it('a header with an unknown kind, or kind "accounts" (reserved), is refused [red if: a reserved kind is served]', async () => {
    const { path } = await start();
    for (const kind of ['accounts', 'exec']) {
      const r = await request(path, { ...tx(), kind }, body([]));
      expect(okOf(r), kind).toBe(false);
    }
  });
});

/**
 * SC12: on Linux the server refuses a child until its oom_score_adj reads 1000, so a tests-only child does what child.ts does first.
 * A Mac has no oom_score_adj and passes the check over, which is why these children answered there and not on the Linux runner.
 */
const OOM_FIRST = "import { writeFileSync as setOom } from 'node:fs'; try { setOom('/proc/self/oom_score_adj', '1000'); } catch {}\n";

describe.skipIf(gate.skip)('the child (§5 child.ts)', () => {
  it('a child that runs out of its 32 MB heap is parser_crashed, and the server answers the next request [red if: no heap cap, or the crash takes the server]', async () => {
    const { serve } = await import('./main.ts');
    const path = sockPath();
    const f = join(mkdtempSync(join(dir, 'child-')), 'heap.mjs');
    // JS objects, not Buffers: the V8 flag bounds these (Buffers are the cgroup's, image job)
    writeFileSync(f, OOM_FIRST + 'const keep = []; for (;;) keep.push({ a: [1, 2, 3, 4], s: String(keep.length) });\n');
    const srv: { close(): Promise<void> } = await (serve as any)(path, { childScript: f });
    try {
      const id = randomUUID();
      const r = await request(path, tx(id), body([ROW]));
      expect(r.head).toEqual({ v: 1, id, ok: false, code: 'parser_crashed' });
    } finally { await srv.close(); }
    const { path: p2, proc } = await start();
    expect(okOf(await request(p2, tx(), body([ROW])))).toBe(true);
    expect(proc.exitCode).toBeNull();
  }, 60_000);
  it('a ping is answered without starting a child, and `parser health` exits 0 while it listens and non-zero when it does not [red if: the health check is a file check]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await exchange(path, frame(JSON.stringify({ v: 1, id, kind: 'ping' })));
    expect(r.frames[0]).toEqual({ v: 1, id, ok: true });
    const up = spawnSync('sh', [BIN, 'parser', 'health'], { env: { ...BASE_ENV(), PARSER_SOCKET: path }, encoding: 'utf8', timeout: 10_000 });
    expect(up.status, up.stderr).toBe(0);
    const down = spawnSync('sh', [BIN, 'parser', 'health'], { env: { ...BASE_ENV(), PARSER_SOCKET: join(dir, 'none.sock') }, encoding: 'utf8', timeout: 10_000 });
    expect(down.status).not.toBe(0);
  });
});

describe.skipIf(gate.skip)('one request at a time (Q6)', () => {
  it('a second connection while the first is open is answered parser_busy and closed [red if: requests run concurrently]', async () => {
    const { path } = await start();
    const first = connect(path);
    await new Promise((r) => first.on('connect', r));
    first.write(frame(JSON.stringify(tx()))); // the header, no body yet: the first request is in progress
    await new Promise((r) => setTimeout(r, 100));
    const second = await exchange(path, Buffer.concat([frame(JSON.stringify(tx())), frame(body([]))]));
    expect(second.frames).toEqual([expect.objectContaining({ ok: false, code: 'parser_busy' })]);
    first.destroy();
  });
});

describe.skipIf(gate.skip)('the child deadline (injected)', () => {
  it('a child past its deadline is killed and answered parser_timeout; the server lives on [red if: no deadline on the child]', async () => {
    const { serve } = await import('./main.ts');
    const path = sockPath();
    const srv: { close(): Promise<void> } = await (serve as any)(path, { childDeadlineMs: 1 });
    try {
      const id = randomUUID();
      const r = await request(path, tx(id), body([ROW]));
      expect([r.head, r.end].filter((x) => x?.ok === false)).toEqual([{ v: 1, id, ok: false, code: 'parser_timeout' }]);
    } finally { await srv.close(); }
  }, 15_000);
});

describe.skipIf(gate.skip)('SC7: a stalled worker never holds the server busy', () => {
  it('a connection that sends a header and stops is dropped by the read deadline, and the next connection is served [red if: no read deadline]', async () => {
    const { path } = await start();
    const stalled = connect(path);
    await new Promise((r) => stalled.on('connect', r));
    stalled.on('error', () => undefined);
    stalled.write(frame(JSON.stringify(tx())));
    const t0 = Date.now();
    let served = false;
    while (Date.now() - t0 < 20_000 && !served) {
      const r = await request(path, tx(), body([ROW]));
      served = okOf(r) && r.end?.end === true;
      if (!served) await new Promise((x) => setTimeout(x, 500));
    }
    stalled.destroy();
    expect(served, 'served within 20 s (the read deadline is at most 10 s)').toBe(true);
  }, 30_000);
});

describe.skipIf(gate.skip)('SC5: residue in the socket directory stops the server (exit 70)', () => {
  /** Runs serve(path, { childScript }) in its own process, since a residue exit ends the process. */
  function runner(path: string, childScript: string): ChildProcess {
    const main = join(ROOT, 'apps', 'parser', 'src', 'main.ts');
    const code = `const { serve } = await import(${JSON.stringify(main)}); await serve(${JSON.stringify(path)}, { childScript: ${JSON.stringify(childScript)} });`;
    const proc = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...BASE_ENV(), PARSER_SOCKET: path }, stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(proc);
    return proc;
  }
  async function listening(path: string, proc: ChildProcess) {
    const t0 = Date.now();
    while (Date.now() - t0 < 10_000) {
      if (proc.exitCode !== null) throw new Error(`runner exited ${proc.exitCode}`);
      if (existsSync(path) && statSync(path).isSocket()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('runner did not listen');
  }
  const exited = (proc: ChildProcess, ms: number) => new Promise<number | null>((resolve) => {
    if (proc.exitCode !== null) return resolve(proc.exitCode);
    const t = setTimeout(() => resolve(null), ms);
    proc.on('exit', (c) => { clearTimeout(t); resolve(c); });
  });
  /** A child script that writes a file beside the socket and exits without answering. */
  const leaver = (path: string) => {
    const f = join(mkdtempSync(join(dir, 'child-')), 'leaver.mjs');
    writeFileSync(f, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(dirname(path), 'residue'))}, 'x');\nprocess.exit(0);\n`);
    return f;
  };

  it('a child that leaves a file: the next request ends the server with 70 [red if: the directory check is skipped]', async () => {
    const path = sockPath();
    const proc = runner(path, leaver(path));
    await listening(path, proc);
    const first = await request(path, tx(), body([ROW]));
    expect(first.end?.end === true, 'the leaving child gave no end').toBe(false);
    expect(existsSync(join(dirname(path), 'residue'))).toBe(true);
    await request(path, tx(), body([ROW])).catch(() => undefined);
    expect(await exited(proc, 10_000)).toBe(70);
  }, 30_000);

  it('a child that leaves a file: a ping ends the server with 70 too [red if: the ping skips the residue check]', async () => {
    const path = sockPath();
    const proc = runner(path, leaver(path));
    await listening(path, proc);
    await request(path, tx(), body([ROW]));
    await exchange(path, frame(JSON.stringify({ v: 1, id: randomUUID(), kind: 'ping' }))).catch(() => undefined);
    expect(await exited(proc, 10_000)).toBe(70);
  }, 30_000);

  it('control: a clean child script leaves the server running [red if: the residue check fires on its own socket]', async () => {
    const path = sockPath();
    const f = join(mkdtempSync(join(dir, 'child-')), 'clean.mjs');
    writeFileSync(f, 'process.exit(0);\n');
    const proc = runner(path, f);
    await listening(path, proc);
    await request(path, tx(), body([ROW]));
    await request(path, tx(), body([ROW]));
    expect(await exited(proc, 1_000)).toBeNull();
  }, 30_000);
});

describe.skipIf(gate.skip)('SC7: the server relays, holds nothing, and trusts nothing either side sends', () => {
  /** serve() in-process with a tests-only child script; returns the path and a closer. */
  async function withChild(src: string, opts: Record<string, unknown> = {}) {
    const { serve } = await import('./main.ts');
    const path = sockPath();
    const f = join(mkdtempSync(join(dir, 'child-')), 'child.mjs');
    writeFileSync(f, OOM_FIRST + src);
    const srv: { close(): Promise<void> } = await (serve as any)(path, { childScript: f, ...opts });
    return { path, close: () => srv.close(), server: (srv as unknown as { server: import('node:net').Server }).server };
  }
  /** A child that reads its request, then writes the head, then runs `then` (string of JS; `w(o)` writes one frame, `id` is the request's). */
  const child = (then: string) => `
const chunks = []; let need = null;
const w = (o) => { const b = Buffer.isBuffer(o) ? o : Buffer.from(JSON.stringify(o)); const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return process.stdout.write(Buffer.concat([l, b])); };
process.stdin.on('data', async (c) => {
  chunks.push(c); const b = Buffer.concat(chunks);
  if (need === null && b.length >= 4) need = 4 + b.readUInt32BE(0);
  if (need !== null && b.length >= need && !globalThis.started) {
    globalThis.started = true;
    const id = JSON.parse(b.subarray(4, need)).id;
    w({ v: 1, id, ok: true });
    ${then}
  }
});`;
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

  it('a child frame over 65,536 bytes: the server kills the child and destroys the socket; the next request is served [red if: the server relays an oversized frame]', async () => {
    const s = await withChild(child(`const l = Buffer.alloc(4); l.writeUInt32BE(65_537); process.stdout.write(l); process.stdout.write(Buffer.alloc(65_537, 0x20)); setInterval(() => {}, 1000);`));
    try {
      const r = await exchange(s.path, Buffer.concat([frame(JSON.stringify(tx())), frame(body([ROW]))]));
      expect(r.closed).toBe(true);
      expect(Math.max(...r.sizes), 'no frame over 65,536 reached the worker').toBeLessThanOrEqual(65_536);
      // The relay parses a pipe read before it writes it: when the head and the oversize prefix share one read (writes coalesce under load),
      // the socket is destroyed before the head is relayed. Either way nothing but the head may reach the worker.
      expect(r.frames.length, 'at most the head got through').toBeLessThanOrEqual(1);
      expect(r.frames.every((f) => f.ok === true), 'any frame that got through is the head').toBe(true);
    } finally { await s.close(); }
  }, 20_000);
  it('a child total over 16 MiB in legal frames: killed and the socket destroyed before end [red if: the server does not count its total]', async () => {
    const s = await withChild(child(`const row = { m: 'm'.repeat(60_000) }; let n = 0; const go = () => { while (n++ < 400) { if (!w(row)) return process.stdout.once('drain', go); } w({ v: 1, id, end: true, rows: 400 }); }; go();`));
    try {
      const r = await exchange(s.path, Buffer.concat([frame(JSON.stringify(tx())), frame(body([ROW]))]));
      expect(r.closed).toBe(true);
      expect(r.frames.some((f) => f?.end === true), 'no end reached the worker').toBe(false);
      expect(r.frames.length - 1).toBeLessThan(400);
    } finally { await s.close(); }
  }, 30_000);
  it('a worker that disconnects mid-answer: the child group is killed before the next accept, and the next request is served [red if: the child outlives its worker]', async () => {
    const pidFile = join(mkdtempSync(join(dir, 'pid-')), 'pid');
    const s = await withChild(child(`require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => w({ x: 1 }), 50);`).replace('const chunks', `const require = (await import('node:module')).createRequire(import.meta.url);\nconst chunks`));
    try {
      const first = await exchange(s.path, Buffer.concat([frame(JSON.stringify(tx())), frame(body([ROW]))]), { until: 2 });
      first.socket.destroy();
      const t0 = Date.now();
      while (!existsSync(pidFile) && Date.now() - t0 < 5_000) await new Promise((r) => setTimeout(r, 20));
      const pid = Number((await import('node:fs')).readFileSync(pidFile, 'utf8'));
      while (alive(pid) && Date.now() - t0 < 5_000) await new Promise((r) => setTimeout(r, 20));
      expect(alive(pid), 'the child is gone').toBe(false);
      const next = await request(s.path, tx(), body([ROW]));
      expect(next.head?.code, 'not parser_busy').not.toBe('parser_busy');
    } finally { await s.close(); }
  }, 20_000);
  it('a worker that stops reading cannot hold the server: one deadline covers both directions [red if: the deadline is on reads only]', async () => {
    const s = await withChild(child(`const row = { m: 'm'.repeat(60_000) }; const go = () => { for (;;) { if (!w(row)) return process.stdout.once('drain', go); } }; go();`), { childDeadlineMs: 3_000 }); // the connection deadline is read + child; the child's own deadline frees it too (see the plant note in the report)
    try {
      const c = connect(s.path);
      await new Promise((r) => c.on('connect', r));
      c.on('error', () => undefined);
      c.write(Buffer.concat([frame(JSON.stringify(tx())), frame(body([ROW]))]));
      c.pause(); // never reads: the server's writes back up
      const t0 = Date.now();
      let free = false;
      while (Date.now() - t0 < 20_000 && !free) {
        // a request, not a ping: a ping never claims the server, so only a request shows whether the stalled one still holds it
        const r = await request(s.path, tx(), body([ROW]));
        free = r.head?.code !== 'parser_busy' && r.head !== null;
        if (!free) await new Promise((x) => setTimeout(x, 500));
      }
      c.destroy();
      expect(free, 'the stalled reader was dropped within 20 s').toBe(true);
    } finally { await s.close(); }
  }, 40_000);
  // Isolating case (seceng @ 34655431c: a check covered by a second needs a case only it can pass). A child deadline that lands on a frame
  // boundary answers parser_timeout with sock.end(): the slot is free, but a worker that never reads never sees the end, so the socket stays
  // half-open. Only the connection deadline (read + child) destroys it. POLY-221 C8: the child writes its head and then nothing, so the
  // relay is on a boundary whatever size the pipe reads in (the POLY-196 case streamed 65,536-byte frames and could pause mid-frame on Linux,
  // where it passed by a destroy and proved nothing). The case then reads what was sent: a parser_timeout end proves it took the boundary path.
  it('a stalled reader\'s socket is destroyed by the connection deadline, even after a child timeout answered on a frame boundary [red if: the connection deadline is removed]', async () => {
    const s = await withChild(child(`setInterval(() => {}, 1000);`), { childDeadlineMs: 1_000, readDeadlineMs: 1_000 });
    try {
      const c = connect(s.path);
      await new Promise((r) => c.on('connect', r));
      c.on('error', () => undefined);
      c.write(Buffer.concat([frame(JSON.stringify(tx())), frame(body([ROW]))]));
      c.pause(); // never reads
      const open = () => new Promise<number>((r) => s.server.getConnections((_e, n) => r(n)));
      const t0 = Date.now();
      while (Date.now() - t0 < 8_000 && (await open()) > 0) await new Promise((x) => setTimeout(x, 100));
      const left = await open();
      // What the worker would have read: the head, then the timeout on a boundary (a destroy would have sent no end frame).
      let got = Buffer.alloc(0);
      c.on('data', (d: Buffer) => { got = Buffer.concat([got, d]); });
      const ended = new Promise((r) => { c.once('end', r); c.once('close', r); });
      c.resume();
      await Promise.race([ended, new Promise((r) => setTimeout(r, 2_000))]);
      c.destroy();
      const frames: any[] = [];
      for (let i = 0; i + 4 <= got.length && i + 4 + got.readUInt32BE(i) <= got.length; i += 4 + got.readUInt32BE(i)) frames.push(JSON.parse(got.subarray(i + 4, i + 4 + got.readUInt32BE(i)).toString('utf8')));
      expect(frames.map((f) => f.code ?? (f.ok === true ? 'head' : '?')), 'the head, then parser_timeout on a boundary').toEqual(['head', 'parser_timeout']);
      expect(left, 'the server holds no socket 8 s after a 2 s connection deadline').toBe(0);
    } finally { await s.close(); }
  }, 30_000);
});
