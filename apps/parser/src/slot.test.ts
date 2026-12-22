// POLY-196 Addendum 4 (ruling.md @ e628fb385): the child's lifecycle as one state machine, one test per event ordering. (1)–(11) drive
// ChildSlot with a fake child (emitted events) and fake timers; (12)–(14) run through serve() with an injected process table, where the
// running child is seen as a container would see it (under PID 1: residue unless it is the live child). Titles end [red if: <wrong build>].
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { residueCheck, serve, type ParserServer } from './server.ts';
import { ChildSlot, type Settle } from './slot.ts';
import { gateFile, socketRefusal } from '../../../tests/db/helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only (one probe per file, never a child's exit code)

const DEADLINE = 8_000;
const BOUND = 2_000;

class FakeChild extends EventEmitter {
  constructor(readonly pid: number | undefined) {
    super();
  }
}

/** A slot with recording hooks, claimed and running one fake child. */
function running(pid: number | null = 4242) {
  const kills: number[] = [];
  const stuck: string[] = [];
  const answers: Settle[] = [];
  const slot = new ChildSlot({ deadlineMs: DEADLINE, reapBoundMs: BOUND, kill: (p) => kills.push(p), stuck: (w) => stuck.push(w) });
  expect(slot.claim()).toBe(true);
  const child = new FakeChild(pid ?? undefined);
  const run = slot.run(child, (x) => answers.push(x));
  let freed = false;
  void run.done.then(() => (freed = true));
  return { slot, child, run, kills, stuck, answers, freed: () => freed };
}
const exit = (c: FakeChild): void => void c.emit('exit', 0, null);
const close = (c: FakeChild): void => void c.emit('close', 0, null);
/** Lets the `done` promise's resolution run. */
const tick = (): Promise<void> => Promise.resolve().then(() => undefined);

describe('ChildSlot orderings (fake child, fake timers)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('(1) data, stdout end, exit, close: answered once by close, Free, no exit 70 [red if: a bound outlives the request]', async () => {
    const t = running();
    expect([t.slot.state, t.slot.live, t.slot.busy]).toEqual(['running', 4242, true]);
    exit(t.child);
    expect(t.slot.state).toBe('draining');
    expect(t.slot.live).toBe(4242);
    close(t.child);
    await tick();
    expect(t.answers).toEqual([null]);
    expect([t.slot.state, t.slot.live, t.slot.busy, t.freed()]).toEqual(['free', null, false, true]);
    vi.advanceTimersByTime(DEADLINE + BOUND * 2);
    expect(t.stuck).toEqual([]);
  });

  it('(2) exit, then data, then close (the answer still in the pipe after the reap): live stays until close [red if: live clears at exit]', async () => {
    const t = running();
    exit(t.child);
    // Data relayed while Draining: the slot is untouched.
    expect([t.slot.state, t.slot.live]).toEqual(['draining', 4242]);
    vi.advanceTimersByTime(BOUND + 100);
    expect(t.stuck, 'the reap bound is not armed by an exit').toEqual([]);
    close(t.child);
    await tick();
    expect([t.slot.state, t.answers]).toEqual(['free', [null]]);
    vi.advanceTimersByTime(DEADLINE + BOUND);
    expect(t.stuck).toEqual([]);
  });

  it('(3) deadline, exit, close: parser_timeout, Killing until the exit, then Free [red if: the timeout frees before the reap]', async () => {
    const t = running();
    vi.advanceTimersByTime(DEADLINE);
    expect(t.answers).toEqual(['parser_timeout']);
    expect([t.slot.state, t.slot.live, t.kills]).toEqual(['killing', 4242, [4242]]);
    exit(t.child);
    await tick();
    expect([t.slot.state, t.slot.live, t.freed()]).toEqual(['free', null, true]);
    close(t.child);
    expect(t.answers, 'close after settle answers nothing').toEqual(['parser_timeout']);
    vi.advanceTimersByTime(BOUND * 3);
    expect(t.stuck).toEqual([]);
  });

  it('(4) exit, deadline, close: Draining keeps the deadline; it settles parser_timeout and frees at once [red if: Draining drops the deadline]', async () => {
    const t = running();
    exit(t.child);
    vi.advanceTimersByTime(DEADLINE);
    await tick();
    expect(t.answers).toEqual(['parser_timeout']);
    expect(t.slot.state).toBe('free');
    close(t.child);
    vi.advanceTimersByTime(BOUND * 3);
    expect([t.answers, t.stuck]).toEqual([['parser_timeout'], []]);
  });

  it('(5) socket close while Running: destroy, the group is killed, Killing until the exit [red if: a disconnect leaves the child running]', async () => {
    const t = running();
    t.run.settle('destroy');
    expect([t.answers, t.kills, t.slot.state, t.slot.live]).toEqual([['destroy'], [4242], 'killing', 4242]);
    exit(t.child);
    await tick();
    expect(t.slot.state).toBe('free');
    vi.advanceTimersByTime(DEADLINE + BOUND);
    expect(t.stuck).toEqual([]);
  });

  it('(6) socket close after exit (Draining): destroy and Free at once, no reap bound [red if: a bound is armed for a reaped child]', async () => {
    const t = running();
    exit(t.child);
    t.run.settle('destroy');
    await tick();
    expect([t.answers, t.slot.state]).toEqual([['destroy'], 'free']);
    close(t.child);
    vi.advanceTimersByTime(DEADLINE + BOUND * 2);
    expect(t.stuck).toEqual([]);
  });

  it('(7) over cap: destroy, killed, Free after the exit [red if: an over-cap answer keeps relaying]', async () => {
    const t = running();
    t.run.settle('destroy');
    close(t.child); // ignored: settled
    exit(t.child);
    await tick();
    expect([t.answers, t.kills.length >= 1, t.slot.state]).toEqual([['destroy'], true, 'free']);
  });

  it('(8) spawn error (no pid): parser_crashed answer (null) and Free at once, live never set [red if: a failed spawn holds the slot]', async () => {
    const t = running(null);
    await tick();
    expect([t.answers, t.slot.state, t.slot.live, t.kills]).toEqual([[null], 'free', null, []]);
    t.child.emit('error', new Error('spawn ENOENT'));
    vi.advanceTimersByTime(DEADLINE + BOUND * 2);
    expect(t.stuck).toEqual([]);
  });

  it('(9) oom not ready: settle(null), killed, Free after the exit [red if: a child that is not the OOM victim gets a byte or is left]', async () => {
    const t = running();
    t.run.settle(null);
    expect([t.answers, t.kills, t.slot.state]).toEqual([[null], [4242], 'killing']);
    exit(t.child);
    await tick();
    expect(t.slot.state).toBe('free');
  });

  it('(10) a kill with no exit: the reap bound gives unreaped, once [red if: a child that will not die keeps the server busy forever]', () => {
    const t = running();
    t.run.settle('destroy');
    vi.advanceTimersByTime(BOUND - 1);
    expect(t.stuck).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(t.stuck).toEqual(['unreaped']);
    expect(t.slot.state).toBe('killing');
  });

  it('(11) deadline and socket close both: one settle, one kill, one reap bound [red if: a second settle re-arms or re-answers]', async () => {
    const t = running();
    vi.advanceTimersByTime(DEADLINE);
    t.run.settle('destroy');
    expect([t.answers, t.kills]).toEqual([['parser_timeout'], [4242]]);
    vi.advanceTimersByTime(BOUND);
    // The busy bound (deadline + reap bound from the spawn) falls due in the same tick; the reap bound was armed once.
    expect(t.stuck.filter((w) => w === 'unreaped')).toEqual(['unreaped']);
    exit(t.child);
    await tick();
    expect(t.slot.state).toBe('free');
  });

  it('(15) a ping in Draining: the reaped pid is not exempt, so a new ppid-1 process at the old pid is residue [red if: live is exempt after exit]', () => {
    const t = running();
    expect(t.slot.exempt, 'Running: the child is exempt').toBe(4242);
    exit(t.child);
    expect(t.slot.state).toBe('draining');
    expect(t.slot.exempt).toBeNull();
    const d = mkdtempSync(join(tmpdir(), 'px-'));
    try {
      const scan = residueCheck(join(d, 'parser.sock'), () => null, () => t.slot.exempt, new Set(), {
        inContainer: true,
        pause: () => undefined,
        report: () => undefined,
        read: () => [{ pid: 4242, ppid: 1, pgid: 4242 }],
      });
      expect(scan()).toBe('process');
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('a busy bound ends a request that never frees: deadline + reap bound from the spawn [red if: busy can last forever]', () => {
    // The backstop: a child that never exits after the deadline's kill; the busy bound falls due with the reap bound.
    const t = running();
    vi.advanceTimersByTime(DEADLINE + BOUND);
    expect(t.stuck).toContain('busy');
  });
});

describe.skipIf(gate.skip)('ChildSlot with serve(): pings and busy connections never write the slot', () => {
  const dirs: string[] = [];
  let srv: ParserServer | null = null;
  afterEach(async () => {
    await srv?.close();
    srv = null;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const frame = (b: Buffer): Buffer => {
    const p = Buffer.alloc(4);
    p.writeUInt32BE(b.length);
    return Buffer.concat([p, b]);
  };
  /** One connection: header (and body), read to EOF. */
  const send = (sock: string, header: object, body?: string): Promise<string> =>
    new Promise((resolve) => {
      const c = connect(sock);
      const got: Buffer[] = [];
      c.on('data', (b: Buffer) => got.push(b));
      c.on('error', () => resolve('error'));
      c.on('close', () => resolve(Buffer.concat(got).toString('latin1')));
      c.write(frame(Buffer.from(JSON.stringify(header))));
      if (body !== undefined) c.write(frame(Buffer.from(body)));
    });
  const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const tx = (n: number) => ({ v: 1, id: id(n), kind: 'transactions', format: 'fake-rows/1' });
  const ping = (n: number) => ({ v: 1, id: id(n), kind: 'ping' });

  /** A server whose child runs `ms` and names itself in a file the injected table reads (as a process under PID 1 in a container). */
  async function slowServer(ms: number) {
    const d = mkdtempSync(join(tmpdir(), 'ps-'));
    dirs.push(d);
    mkdirSync(join(d, 's'));
    const sock = join(d, 's', 'parser.sock');
    const pidFile = join(d, 'child.pid');
    const script = join(d, 'slow.mjs');
    writeFileSync(script, `import { writeFileSync, rmSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetTimeout(() => { rmSync(${JSON.stringify(pidFile)}); process.exit(0); }, ${ms});\n`);
    const seen: string[] = [];
    srv = await serve(sock, {
      childScript: script,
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
    return { sock, seen };
  }

  it('(12) a ping while Running: answered, the child stays live and exempt, a second ping too [red if: a ping clears live]', async () => {
    const { sock, seen } = await slowServer(800);
    const request = send(sock, tx(1), '{}\n');
    await new Promise((r) => setTimeout(r, 200));
    const first = await send(sock, ping(2));
    const second = await send(sock, ping(3));
    await request;
    expect(first).toContain('"ok":true');
    expect(second).toContain('"ok":true');
    expect(seen).toEqual([]);
  }, 15_000);

  it('(13) a busy connection while Running: parser_busy, and the slot is unchanged (a ping after it passes) [red if: a busy refusal clears live or busy]', async () => {
    const { sock, seen } = await slowServer(800);
    const request = send(sock, tx(1), '{}\n');
    await new Promise((r) => setTimeout(r, 200));
    expect(await send(sock, tx(2), '{}\n')).toContain('"code":"parser_busy"');
    expect(await send(sock, tx(3), '{}\n'), 'still busy: the refusal did not free the slot').toContain('"code":"parser_busy"');
    const pinged = await send(sock, ping(4));
    expect(pinged, `the ping after two refusals; seen: ${JSON.stringify(seen)}`).toContain('"ok":true');
    await request;
    expect(seen).toEqual([]);
  }, 15_000);

  it('(14) a ping after Free: live is null, and the next request runs [red if: the slot is not freed after the reap]', async () => {
    const { sock, seen } = await slowServer(50);
    await send(sock, tx(1), '{}\n');
    expect(await send(sock, ping(2))).toContain('"ok":true');
    expect(await send(sock, tx(3), '{}\n')).not.toContain('parser_busy');
    expect(seen).toEqual([]);
  }, 15_000);

  it('Claimed: a header with no body holds the slot only until the read deadline; then the next request runs [red if: a bodiless header keeps the server busy]', async () => {
    const d = mkdtempSync(join(tmpdir(), 'pc-'));
    dirs.push(d);
    mkdirSync(join(d, 's'));
    const sock = join(d, 's', 'parser.sock');
    srv = await serve(sock, { readDeadlineMs: 300, checkResidue: () => null });
    const held = connect(sock);
    held.on('error', () => undefined);
    held.write(frame(Buffer.from(JSON.stringify(tx(1)))));
    await new Promise((r) => setTimeout(r, 100));
    expect(await send(sock, tx(2), '{}\n'), 'claimed: busy').toContain('"code":"parser_busy"');
    await new Promise((r) => setTimeout(r, 400));
    expect(await send(sock, tx(3), '{}\n'), 'the read deadline released the claim').not.toContain('parser_busy');
    held.destroy();
  }, 15_000);
});

describe('Claimed exempts nothing', () => {
  it('a claimed slot (no child yet) has no live and no exempt pid: the pre-spawn scan exempts nothing [red if: Claimed exempts a pid]', () => {
    const slot = new ChildSlot({ deadlineMs: DEADLINE, reapBoundMs: BOUND, kill: () => undefined, stuck: () => undefined });
    expect(slot.claim()).toBe(true);
    expect([slot.state, slot.busy, slot.live, slot.exempt]).toEqual(['claimed', true, null, null]);
    expect(slot.claim(), 'a second claim is refused').toBe(false);
    slot.release();
    expect([slot.state, slot.busy]).toEqual(['free', false]);
  });
});
