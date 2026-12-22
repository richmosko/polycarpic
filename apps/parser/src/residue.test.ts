// POLY-196 SC5 "Exec tree" and reap bound (security-conditions.md @ 360fc780c): the container rule over an injected process table, and a
// child that is never reaped ending the server. Titles end [red if: <wrong build>].
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PARSER_REAP_BOUND_MS, residueCheck, serve, type ParserServer } from './server.ts';
import { gateFile, socketRefusal } from '../../../tests/db/helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only (one probe per file, never a child's exit code)

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'pr-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

type Row = { pid: number; ppid: number; pgid: number; cmdline?: string; sid?: number };
/** The container rule over `first`, then `second` on the confirming re-scan (the same table when absent). */
const verdict = (first: Row[], second: Row[] = first): string | null => {
  let n = 0;
  return residueCheck(join(tmp(), 'parser.sock'), () => null, () => null, new Set(), {
    read: () => (n++ === 0 ? first : second),
    pause: () => undefined,
    report: () => undefined,
    inContainer: true,
  })();
};
const P1: Row = { pid: 1, ppid: 0, pgid: 1 };

describe('SC5 exec tree (container rule)', () => {
  it('an outside exec and what it forks {40:0, 41:40, 42:41} is clean [red if: a $(…) subshell of the health exec is residue]', () =>
    expect(verdict([P1, { pid: 40, ppid: 0, pgid: 40 }, { pid: 41, ppid: 40, pgid: 40 }, { pid: 42, ppid: 41, pgid: 40 }])).toBeNull());
  it("a stray {50:1} with the health check's cmdline is residue [red if: a process is exempted by its cmdline]", () =>
    expect(verdict([P1, { pid: 50, ppid: 1, pgid: 50, cmdline: '/app/bin/polycarpic parser health' }])).toBe('process'));
  it('a stray {60:1} in its own session is residue [red if: a setsid escape is exempted]', () =>
    expect(verdict([P1, { pid: 60, ppid: 1, pgid: 60, sid: 60 }, { pid: 61, ppid: 60, pgid: 60, sid: 60 }])).toBe('process'));
  it('the walk never passes through PID 1 [red if: an orphan is exempted because PID 1 has ppid 0]', () =>
    expect(verdict([P1, { pid: 70, ppid: 1, pgid: 70 }])).toBe('process'));
  it('a chain broken in one read but clean on the re-scan is not residue [red if: a non-atomic /proc read exits 70]', () =>
    expect(verdict([P1, { pid: 81, ppid: 80, pgid: 80 }], [P1])).toBeNull());
  it('a chain broken on both scans is residue [red if: a vanished parent exempts its child]', () =>
    expect(verdict([P1, { pid: 81, ppid: 80, pgid: 80 }])).toBe('process'));
  it('a chain broken, then reparented to PID 1, is residue', () =>
    expect(verdict([P1, { pid: 81, ppid: 80, pgid: 80 }], [P1, { pid: 81, ppid: 1, pgid: 80 }])).toBe('process'));
});

describe.skipIf(gate.skip)('SC5 reap bound', () => {
  let srv: ParserServer | null = null;
  let held: number | null = null;
  afterEach(async () => {
    if (held !== null) {
      try {
        process.kill(-held, 'SIGKILL');
      } catch {
        // already gone
      }
    }
    await srv?.close();
    srv = null;
    held = null;
  });

  it(`a child not reaped within ${PARSER_REAP_BOUND_MS} ms of its kill ends the server as residue [red if: a stuck child leaves the server busy forever]`, async () => {
    const d = tmp();
    // A child that sends an over-cap frame prefix (so the server kills it at once) and then never exits; the kill is a no-op here.
    const script = join(d, 'stuck.mjs');
    writeFileSync(script, 'process.stdout.write(Buffer.from([0xff, 0xff, 0xff, 0xff])); setInterval(() => {}, 1e6);\n');
    mkdirSync(join(d, 's'));
    const sock = join(d, 's', 'parser.sock');
    const seen: { what: string; at: number }[] = [];
    srv = await serve(sock, {
      childScript: script,
      childDeadlineMs: 30_000,
      checkResidue: () => null,
      onResidue: (what) => seen.push({ what, at: Date.now() }),
      kill: (pid) => {
        held = pid;
      },
    });
    const t0 = Date.now();
    const c = connect(sock);
    c.on('error', () => undefined);
    const frame = (b: Buffer): Buffer => {
      const p = Buffer.alloc(4);
      p.writeUInt32BE(b.length);
      return Buffer.concat([p, b]);
    };
    c.write(frame(Buffer.from(JSON.stringify({ v: 1, id: '00000000-0000-4000-8000-000000000001', kind: 'transactions', format: 'fake-rows/1' }))));
    c.write(frame(Buffer.from('{}\n')));
    await new Promise((r) => setTimeout(r, PARSER_REAP_BOUND_MS + 1_500));
    c.destroy();
    expect(held, 'the server killed the child').not.toBeNull();
    expect(seen.map((s) => s.what)).toEqual(['unreaped']);
    expect(seen[0]!.at - t0).toBeGreaterThanOrEqual(PARSER_REAP_BOUND_MS - 100);
  }, 15_000);

  it('a child that exits by itself arms no reap bound: 40 requests, and one whose stdout closes after its exit, then a wait past the bound, no exit [red if: the bound is armed by the kill after the reap (finish runs on close, after exit)]', async () => {
    const d = tmp();
    mkdirSync(join(d, 's'));
    const sock = join(d, 's', 'parser.sock');
    const seen: string[] = [];
    srv = await serve(sock, { onResidue: (what) => seen.push(what) });
    const frame = (b: Buffer): Buffer => {
      const p = Buffer.alloc(4);
      p.writeUInt32BE(b.length);
      return Buffer.concat([p, b]);
    };
    /** One request, read to EOF: true when the answer ends with an end frame for one row. */
    const one = (i: number): Promise<boolean> =>
      new Promise((resolve) => {
        const c = connect(sock);
        const got: Buffer[] = [];
        c.on('data', (b: Buffer) => got.push(b));
        c.on('error', () => resolve(false));
        c.on('close', () => resolve(Buffer.concat(got).toString('latin1').includes('"end":true,"rows":1')));
        const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        c.write(frame(Buffer.from(JSON.stringify({ v: 1, id, kind: 'transactions', format: 'fake-rows/1' }))));
        c.write(frame(Buffer.from('{"a":1}\n')));
      });
    let ok = 0;
    for (let i = 0; i < 40; i++) if (await one(i)) ok++;
    // The bug's order made certain: a child whose grandchild holds its stdout open for 300 ms after the child has exited, so the child's
    // 'close' (where the server kills the group) comes ticks after its 'exit' (the reap).
    const late = join(d, 'late.mjs');
    writeFileSync(
      late,
      "import { spawn } from 'node:child_process';\n" +
        "spawn(process.execPath, ['-e', 'setTimeout(() => {}, 300)'], { stdio: ['ignore', 'inherit', 'ignore'] });\n" +
        'process.exit(0);\n',
    );
    await srv.close();
    rmSync(join(d, 's'), { recursive: true, force: true });
    mkdirSync(join(d, 's'));
    srv = await serve(sock, { childScript: late, onResidue: (what) => seen.push(what) });
    const big = await one(999).then(() => true);
    expect(big).toBe(true);
    await new Promise((r) => setTimeout(r, PARSER_REAP_BOUND_MS + 500));
    expect(ok).toBe(40);
    expect(seen).toEqual([]);
  }, 30_000);

  it('a ping that ends while a request runs leaves its child live: no residue [red if: any connection clears the live child]', async () => {
    const d = tmp();
    mkdirSync(join(d, 's'));
    const sock = join(d, 's', 'parser.sock');
    // A child that runs 800 ms, so pings land while it is the live child. It names itself in a file the injected table reads, as a process
    // under PID 1 in a container would be seen: residue unless it is the live child.
    const pidFile = join(d, 'child.pid');
    const slow = join(d, 'slow.mjs');
    writeFileSync(slow, `import { writeFileSync, rmSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetTimeout(() => { rmSync(${JSON.stringify(pidFile)}); process.exit(0); }, 800);\n`);
    const seen: string[] = [];
    srv = await serve(sock, {
      childScript: slow,
      onResidue: (what) => seen.push(what),
      processTable: {
        inContainer: true,
        pause: () => undefined,
        report: () => undefined,
        read: () => {
          try {
            const pid = Number(readFileSync(pidFile, 'utf8'));
            return [{ pid, ppid: 1, pgid: pid }];
          } catch {
            return [];
          }
        },
      },
    });
    const frame = (b: Buffer): Buffer => {
      const p = Buffer.alloc(4);
      p.writeUInt32BE(b.length);
      return Buffer.concat([p, b]);
    };
    const send = (header: object, body?: string): Promise<string> =>
      new Promise((resolve) => {
        const c = connect(sock);
        const got: Buffer[] = [];
        c.on('data', (b: Buffer) => got.push(b));
        c.on('error', () => resolve('error'));
        c.on('close', () => resolve(Buffer.concat(got).toString('latin1')));
        c.write(frame(Buffer.from(JSON.stringify(header))));
        if (body !== undefined) c.write(frame(Buffer.from(body)));
      });
    const request = send({ v: 1, id: '00000000-0000-4000-8000-000000000101', kind: 'transactions', format: 'fake-rows/1' }, '{}\n');
    await new Promise((r) => setTimeout(r, 200));
    const first = await send({ v: 1, id: '00000000-0000-4000-8000-000000000102', kind: 'ping' });
    const second = await send({ v: 1, id: '00000000-0000-4000-8000-000000000103', kind: 'ping' });
    await request;
    expect(first).toContain('"ok":true');
    expect(second).toContain('"ok":true');
    expect(seen).toEqual([]);
  }, 15_000);
});
