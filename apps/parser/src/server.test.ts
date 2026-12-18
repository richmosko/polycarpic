// POLY-196 (ruling.md @ 954a64fd §5 apps/parser, §1 C3/Q6/I7): the parser service as the image runs it, `bin/polycarpic parser`, with a real
// child per request. No container: the container properties are tests/infra/image/parser-sandbox.test.ts. Titles end [red if: <wrong build>].
// Red today: bin/polycarpic has no `parser` word and apps/parser does not exist.
// Ruling Addendum 2 / seceng SC4, SC5, SC7, SC11: start refusal exits 78; residue exits 70; umask 0117 before listen; on start every entry of the
// socket dir is removed; serve(path, { childScript }) is the tests-only child. The process and SysV residue checks read /proc inside the
// container's PID namespace, so they are proven in tests/infra/image/parser-sandbox.test.ts; the directory check is proven here.
// ASSUMED: a ping answer is { v: 1, id, ok: true, ... }; one connection at a time (a second is parser_busy); serve(path, { childDeadlineMs })
// accepts an injected child deadline for tests; the server's per-connection read deadline is at most PARSER_REQUEST_DEADLINE_MS.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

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
const body = (rows: unknown[]) => JSON.stringify({ format: 'fake-rows/1', rows });

async function start(extraEnv: Record<string, string> = {}, path = sockPath()): Promise<{ path: string; proc: ChildProcess }> {
  const proc = spawn('sh', [BIN, 'parser'], { env: { ...BASE_ENV(), PARSER_SOCKET: path, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.push(proc);
  const t0 = Date.now();
  while (Date.now() - t0 < 10_000) {
    if (proc.exitCode !== null) throw new Error(`parser exited ${proc.exitCode}`);
    if (existsSync(path) && statSync(path).isSocket()) return { path, proc };
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('the parser did not listen within 10 s');
}

/** Sends raw bytes and reads one answer frame (or the close). */
function exchange(path: string, bytes: Buffer, holdOpen = false): Promise<{ answer: any; closed: boolean; socket: Socket }> {
  return new Promise((resolve, reject) => {
    const c = connect(path);
    let buf = Buffer.alloc(0);
    c.on('connect', () => { c.write(bytes); });
    c.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
        const answer = JSON.parse(buf.subarray(4, 4 + buf.readUInt32BE(0)).toString('utf8'));
        if (!holdOpen) c.destroy();
        resolve({ answer, closed: false, socket: c });
      }
    });
    c.on('close', () => resolve({ answer: null, closed: true, socket: c }));
    c.on('error', reject);
  });
}
const request = (path: string, header: Record<string, unknown>, b: Buffer | string) => exchange(path, Buffer.concat([frame(JSON.stringify(header)), frame(b)]));
const tx = (id = randomUUID()) => ({ v: 1, id, kind: 'transactions', format: 'fake-rows/1' });

describe('start (§5: refuses a secret-bearing or unconfigured environment)', () => {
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

describe('requests', () => {
  it('a fake-rows/1 request returns its rows with the request id [red if: the id is not echoed or rows change]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await request(path, tx(id), body([ROW]));
    expect(r.answer).toEqual({ v: 1, id, ok: true, rows: [ROW] });
  });
  it('requests one after another are each answered (the server outlives each child) [red if: the server exits after one request]', async () => {
    const { path } = await start();
    for (let i = 0; i < 3; i++) expect((await request(path, tx(), body([ROW]))).answer.ok).toBe(true);
  });
  it('an unknown format is unknown_format [red if: it is parsed as fake-rows/1]', async () => {
    const { path } = await start();
    const id = randomUUID();
    expect((await request(path, { ...tx(id), format: 'ofx/2' }, body([]))).answer).toEqual({ v: 1, id, ok: false, code: 'unknown_format' });
  });
  it('a body that does not parse is parse_failed [red if: a parse error crashes the server or is reported otherwise]', async () => {
    const { path } = await start();
    const id = randomUUID();
    expect((await request(path, tx(id), '{"format":"fake-rows/1","rows":[')).answer).toEqual({ v: 1, id, ok: false, code: 'parse_failed' });
    expect((await request(path, tx(), body([]))).answer.ok, 'and the next request is served').toBe(true);
  });
  it('a header that is not JSON, or over 4,096 bytes, is frame_invalid [red if: the header cap is missing]', async () => {
    const { path } = await start();
    const a = await exchange(path, Buffer.concat([frame('{nope'), frame(body([]))]));
    expect(a.answer).toMatchObject({ ok: false, code: 'frame_invalid' });
    const big = { ...tx(), pad: 'x'.repeat(4_100) };
    const b = await exchange(path, Buffer.concat([frame(JSON.stringify(big)), frame(body([]))]));
    expect(b.answer).toMatchObject({ ok: false, code: 'frame_invalid' });
  });
  it('a body prefix over 8 MiB is input_too_large from the prefix alone, no body sent [red if: the server reads the body first]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await exchange(path, Buffer.concat([frame(JSON.stringify(tx(id))), be32(8_388_609)]));
    expect(r.answer).toEqual({ v: 1, id, ok: false, code: 'input_too_large' });
  }, 5_000);
  it('a header with an unknown kind, or kind "accounts" (reserved), is refused [red if: a reserved kind is served]', async () => {
    const { path } = await start();
    for (const kind of ['accounts', 'exec']) {
      const r = await request(path, { ...tx(), kind }, body([]));
      expect(r.answer?.ok ?? false, kind).toBe(false);
    }
  });
});

describe('the child (§5 child.ts)', () => {
  it('a child that runs out of its 64 MB heap is parser_crashed, and the server answers the next request [red if: no heap cap, or the crash takes the server]', async () => {
    const { path, proc } = await start();
    // About 2.8 million empty objects: well over a 64 MB heap once parsed, under the 8 MiB input cap.
    const items = '{},'.repeat(2_700_000);
    const bomb = `{"format":"fake-rows/1","rows":[${items}{}]}`;
    expect(Buffer.byteLength(bomb)).toBeLessThan(8_388_608);
    const id = randomUUID();
    const r = await request(path, tx(id), bomb);
    expect(r.answer).toEqual({ v: 1, id, ok: false, code: 'parser_crashed' });
    expect(proc.exitCode).toBeNull();
    expect((await request(path, tx(), body([ROW]))).answer.ok).toBe(true);
  }, 30_000);
  it('a ping is answered without starting a child, and `parser health` exits 0 while it listens and non-zero when it does not [red if: the health check is a file check]', async () => {
    const { path } = await start();
    const id = randomUUID();
    const r = await exchange(path, frame(JSON.stringify({ v: 1, id, kind: 'ping' })));
    expect(r.answer).toMatchObject({ v: 1, id, ok: true });
    const up = spawnSync('sh', [BIN, 'parser', 'health'], { env: { ...BASE_ENV(), PARSER_SOCKET: path }, encoding: 'utf8', timeout: 10_000 });
    expect(up.status, up.stderr).toBe(0);
    const down = spawnSync('sh', [BIN, 'parser', 'health'], { env: { ...BASE_ENV(), PARSER_SOCKET: join(dir, 'none.sock') }, encoding: 'utf8', timeout: 10_000 });
    expect(down.status).not.toBe(0);
  });
});

describe('one request at a time (Q6)', () => {
  it('a second connection while the first is open is answered parser_busy and closed [red if: requests run concurrently]', async () => {
    const { path } = await start();
    const first = connect(path);
    await new Promise((r) => first.on('connect', r));
    first.write(frame(JSON.stringify(tx()))); // the header, no body yet: the first request is in progress
    await new Promise((r) => setTimeout(r, 100));
    const second = await exchange(path, Buffer.concat([frame(JSON.stringify(tx())), frame(body([]))]));
    expect(second.answer).toMatchObject({ ok: false, code: 'parser_busy' });
    first.destroy();
  });
});

describe('the child deadline (injected)', () => {
  it('a child past its deadline is killed and answered parser_timeout; the server lives on [red if: no deadline on the child]', async () => {
    const { serve } = await import('./main.ts');
    const path = sockPath();
    const srv: { close(): Promise<void> } = await (serve as any)(path, { childDeadlineMs: 1 });
    try {
      const id = randomUUID();
      expect((await request(path, tx(id), body([ROW]))).answer).toEqual({ v: 1, id, ok: false, code: 'parser_timeout' });
    } finally { await srv.close(); }
  }, 15_000);
});

describe('SC7: a stalled worker never holds the server busy', () => {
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
      served = r.answer?.ok === true;
      if (!served) await new Promise((x) => setTimeout(x, 500));
    }
    stalled.destroy();
    expect(served, 'served within 20 s (the read deadline is at most 10 s)').toBe(true);
  }, 30_000);
});

describe('SC5: residue in the socket directory stops the server (exit 70)', () => {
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
    expect(first.answer?.ok ?? false, 'the leaving child gave no rows').toBe(false);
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
