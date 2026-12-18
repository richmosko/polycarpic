// POLY-196 SC5 "Exec tree" and reap bound (security-conditions.md @ 360fc780c): the container rule over an injected process table, and a
// child that is never reaped ending the server. Titles end [red if: <wrong build>].
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PARSER_REAP_BOUND_MS, residueCheck, serve, type ParserServer } from './server.ts';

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

describe('SC5 reap bound', () => {
  let srv: ParserServer | null = null;
  let held: ChildProcess | null = null;
  afterEach(async () => {
    if (held?.pid !== undefined) {
      try {
        process.kill(-held.pid, 'SIGKILL');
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
      kill: (c) => {
        held = c;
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
});
