// The parser sandbox's server (POLY-196 ruling §5, Addendum 2; SECURITY C-98, SC4, SC5, SC7, SC12). It holds no secret, no network and no
// database socket. One request at a time: the header and body are read under one read deadline with both caps checked from the length
// prefix, a fresh child parses, and its one answer frame is relayed. A second connection is answered `parser_busy`; a ping never starts a
// child. Before every child and on every ping the server looks for residue (SC5) and exits 70 on any, so Docker restarts it clean.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChildSlot, type Settle } from './slot.ts';
import {
  byteReader,
  decodeJson,
  encodeFrame,
  encodeJson,
  FrameInvalid,
  FrameTooLarge,
  isParserFormat,
  PARSER_ANSWER_MAX_BYTES,
  PARSER_CHILD_DEADLINE_MS,
  PARSER_CHILD_HEAP_MB,
  PARSER_HEADER_MAX_BYTES,
  PARSER_INPUT_MAX_BYTES,
  PARSER_ROW_MAX_BYTES,
  readFrame,
  readHeader,
  type ByteReader,
  type ParseAnswerEnd,
  type ParseAnswerHead,
  type ParseHeader,
  type ParserRefusal,
} from '@poly/parse';

/** The server's read deadline per connection: a stalled worker never holds the server busy (SC7). */
export const PARSER_READ_DEADLINE_MS = 5_000;
/** Exit codes (SC11): residue found; start refused. */
export const EXIT_RESIDUE = 70;
export const EXIT_START_REFUSED = 78;

const SHIPPED_CHILD = fileURLToPath(new URL('./child.ts', import.meta.url));
const NIL_ID = '00000000-0000-0000-0000-000000000000';

export interface ServeOptions {
  /** Tests only: a child script in place of the shipped one. The shipped entrypoint never passes it. */
  childScript?: string;
  childDeadlineMs?: number;
  readDeadlineMs?: number;
  /** Tests only: the residue check, and what happens when it finds residue (default: exit 70). */
  checkResidue?: () => string | null;
  onResidue?: (what: string, detail?: Record<string, unknown>) => void;
  /** Tests only: the process table the default residue check reads (see residueCheck). */
  processTable?: Partial<ProcessTable>;
  /** Tests only: how a child's group is killed, by its pid (a no-op proves the reap bound). */
  kill?: (pid: number) => void;
}

/** SC5 reap bound: a child not reaped this long after its kill, or a request busy this long past the child deadline, exits 70. */
export const PARSER_REAP_BOUND_MS = 2_000;

export interface ParserServer {
  server: Server;
  close(): Promise<void>;
}

/** A one-frame answer: a refusal head, which ends the answer (Addendum 3). */
const answerBytes = (id: string, body: { ok: false; code: ParserRefusal }): Uint8Array => encodeFrame(encodeJson({ v: 1, id, ...body } satisfies ParseAnswerHead));
/** A ping's answer: an ok head and an end with no rows. */
const pong = (id: string): Uint8Array =>
  Buffer.concat([encodeFrame(encodeJson({ v: 1, id, ok: true } satisfies ParseAnswerHead)), encodeFrame(encodeJson({ v: 1, id, end: true, rows: 0 } satisfies ParseAnswerEnd))]);

/** Every process in this pid namespace's /proc, with its ppid and process group. Empty where there is no /proc. */
type Proc = { pid: number; ppid: number; pgid: number; state?: string; comm?: string };
function processes(): Proc[] {
  let names: string[];
  try {
    names = readdirSync('/proc');
  } catch {
    return [];
  }
  const out: Proc[] = [];
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    try {
      const stat = readFileSync(`/proc/${n}/stat`, 'utf8');
      // pid (comm) state ppid pgrp ...: comm may hold spaces and parens, so split after the last ')'.
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      // state and comm are kept for the exit-70 evidence line only; no rule reads them.
      out.push({ pid: Number(n), ppid: Number(rest[1]), pgid: Number(rest[2]), state: rest[0], comm: stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')')).slice(0, 16) });
    } catch {
      // the process ended between the listing and the read
    }
  }
  return out;
}

const nonEmptyTable = (path: string): boolean => {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').length > 1;
  } catch {
    return false;
  }
};

/**
 * SC5 (b): residue, or null. In the container (this server is PID 1) every process but PID 1, the live child and an exec from outside
 * with what it forks (a chain of parents ending at ppid 0, the health check) is residue, and so is any SysV or POSIX message-queue object. Outside a container (a test host, where this
 * process has other children) only a process left in a past child's group is residue; the setsid case is proven in the image job. The directory must hold the socket alone.
 */
export interface ProcessTable {
  /** The processes in this pid namespace, with ppid and process group (default: read from /proc). */
  read: () => Proc[];
  /** Waits before the confirming re-scan (default: blocks 50 ms; tests pass a no-op). */
  pause: () => void;
  /** Whether the container rule applies (default: this process is PID 1). */
  inContainer: boolean;
  /** Where a `process` verdict's evidence goes (default: one JSON line on stderr, for the operator and the image job). */
  report: (found: { first: ResidueProcess; second: ResidueProcess }) => void;
}

/** A residue process as a scan saw it: ids and the chain of parents only (no cmdline: SC9 keeps argument text out of logs). */
export interface ResidueProcess {
  rule: 'pid1' | 'broken' | 'past_group';
  pid: number;
  /** The chain of parents as read, from the offender up: each with ppid, pgid, state and comm (null where the table had no entry). */
  chain: { pid: number; ppid: number | null; pgid: number | null; state: string | null; comm: string | null }[];
  live: number | null;
  self: number;
  procs: number;
}

const reportResidue = (found: { first: ResidueProcess; second: ResidueProcess }): void => {
  process.stderr.write(`${JSON.stringify({ msg: 'parser residue', reason: 'process', first: found.first, second: found.second })}\n`);
};

const sleep50 = (): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);

/** How a process's chain of parents ends: at an outside exec (ppid 0, not PID 1), at PID 1, or broken by a parent missing from the table. */
function chainOf(pid: number, parent: ReadonlyMap<number, number>): 'outside' | 'pid1' | 'broken' {
  for (let at = pid, hops = 0; hops < 4096; hops++) {
    // Never walk through PID 1: its ppid is 0, which would exempt every orphan.
    if (at === 1) return 'pid1';
    const pp = parent.get(at);
    if (pp === undefined) return 'broken';
    if (pp === 0) return 'outside';
    at = pp;
  }
  return 'broken';
}

export function residueCheck(
  socketPath: string,
  socketIno: () => number | null,
  liveChild: () => number | null,
  pastGroups: ReadonlySet<number>,
  table: Partial<ProcessTable> = {},
): () => string | null {
  const read = table.read ?? processes;
  const report = table.report ?? reportResidue;
  const pause = table.pause ?? sleep50;
  return () => {
    const dir = dirname(socketPath);
    for (const e of readdirSync(dir)) {
      if (e !== basename(socketPath)) return 'dir_entry';
      const ino = socketIno();
      if (ino !== null && lstatSync(join(dir, e)).ino !== ino) return 'dir_entry';
    }
    const live = liveChild();
    const inContainer = table.inContainer ?? process.pid === 1;
    const all = read();
    /**
     * SC5 "Exec tree" (@ 86f401925): exempt only a process whose chain of parents reaches a ppid-0 process other than PID 1 before PID 1:
     * an outside exec (the health check) and what it forks, e.g. bin/polycarpic's `$(dirname …)`. A child that escapes is reparented to
     * PID 1 and can never join such a tree; a chain broken by a parent missing from the table is residue. Nothing is exempted by cmdline,
     * comm, session, pgid or uid.
     */
    /** One full scan of a fresh table: true when a process is residue. */
    /** One full scan of a fresh table: the first residue process with its chain of parents, or null. */
    const scan = (all: readonly Proc[]): ResidueProcess | null => {
      const byPid = new Map(all.map((p) => [p.pid, p]));
      const parent = new Map(all.map((p) => [p.pid, p.ppid]));
      for (const p of all) {
        if (p.pid === process.pid || p.pid === live || (inContainer && p.pid === 1)) continue;
        const ended = inContainer ? chainOf(p.pid, parent) : pastGroups.has(p.pgid) ? 'past_group' : 'outside';
        if (ended !== 'outside') {
          const chain: ResidueProcess['chain'] = [];
          for (let at: number | undefined = p.pid; at !== undefined && chain.length < 16; at = at === 1 ? undefined : parent.get(at)) {
            const q = byPid.get(at);
            chain.push({ pid: at, ppid: q?.ppid ?? null, pgid: q?.pgid ?? null, state: q?.state ?? null, comm: q?.comm ?? null });
          }
          // rule: which test failed — the chain reached PID 1, broke on a parent missing from the table, or (outside a container) a past group.
          return { rule: ended, pid: p.pid, chain, live, self: process.pid, procs: all.length };
        }
      }
      return null;
    };
    // A /proc read is not atomic: an exec's `$(…)` subshell that exits mid-read can leave a chain broken. A `process` verdict stands only
    // if a fresh full scan 50 ms later finds process residue too (SC5 @ 360fc780c).
    const first = scan(all);
    if (first !== null) {
      pause();
      const second = scan(read());
      if (second !== null) {
        report({ first, second });
        return 'process';
      }
    }
    if (inContainer) {
      for (const t of ['/proc/sysvipc/shm', '/proc/sysvipc/msg', '/proc/sysvipc/sem']) if (nonEmptyTable(t)) return 'sysv';
      try {
        if (readdirSync('/dev/mqueue').length > 0) return 'mqueue';
      } catch {
        // no mqueue mount: nothing can be left there
      }
    }
    return null;
  };
}

/** Kills a child's whole process group; a group already gone is fine. */
const killGroup = (pid: number): void => {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // ESRCH: the group has ended
  }
};

/** True where the kernel has a per-process OOM score (Linux); elsewhere (a developer's Mac) the SC12 check is passed over. */
const HAS_OOM_SCORE = existsSync('/proc/self/oom_score_adj');

/** SC12: waits until `/proc/<child>/oom_score_adj` reads 1000. False when the child exits first, or the request ends. */
async function oomReady(child: ChildProcess, ended: () => boolean): Promise<boolean> {
  if (!HAS_OOM_SCORE) return true;
  for (;;) {
    if (ended() || child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return false;
    try {
      if (readFileSync(`/proc/${child.pid}/oom_score_adj`, 'utf8').trim() === '1000') return true;
    } catch {
      return false;
    }
    await new Promise((r) => setTimeout(r, 2));
  }
}

/**
 * Runs one child over one request (POLY-196 Addendum 3, Addendum 4). The server holds neither the body nor the answer: the body's bytes are
 * piped from the socket to the child's stdin as they arrive, and the answer's from the child's stdout to the socket, with backpressure both
 * ways. The child's lifecycle (live, busy, its timers, the kill) is ChildSlot's; this function only relays and reports events to it.
 */
function runChild(slot: ChildSlot, script: string, header: ParseHeader, bodyLen: number, reader: ByteReader, sock: Socket, bodyRead: () => void, spawned: (pid: number) => void): Promise<void> {
  const child = spawn(process.execPath, [`--max-old-space-size=${PARSER_CHILD_HEAP_MB}`, '--v8-pool-size=1', '--disallow-code-generation-from-strings', script], {
    env: {},
    cwd: '/',
    detached: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  if (child.pid !== undefined) spawned(child.pid);
  let wake = (): void => undefined;
  // Addendum 3: the answer is relayed as it comes; only frame prefixes are read. `pre` holds a prefix split across chunks.
  let pre = 0;
  let preBytes = 0;
  let left = 0;
  let total = 0;
  let relayed = 0;
  const atBoundary = (): boolean => left === 0 && preBytes === 0;
  /** How the answer ends, once (called by the slot's settle). */
  const answer = (x: Settle): void => {
    wake();
    if (x === 'destroy') sock.destroy();
    else if (x === null) {
      if (relayed > 0 && atBoundary()) sock.end();
      else if (relayed === 0) sock.end(answerBytes(header.id, { ok: false, code: 'parser_crashed' }));
      else sock.destroy();
    } else if (atBoundary()) sock.end(answerBytes(header.id, { ok: false, code: x as ParserRefusal }));
    else sock.destroy();
  };
  const run = slot.run(child, answer);
  sock.once('close', () => run.settle('destroy'));

  child.stdout?.on('data', (chunk: Buffer) => {
    if (run.settled) return;
    for (let i = 0; i < chunk.length; ) {
      if (left > 0) {
        const n = Math.min(left, chunk.length - i);
        left -= n;
        i += n;
        continue;
      }
      pre = (pre * 256 + chunk[i]!) >>> 0;
      preBytes++;
      i++;
      if (preBytes === 4) {
        // A frame or a running total over its cap: the child is killed and the socket destroyed; nothing more is relayed.
        if (pre > PARSER_ROW_MAX_BYTES) return run.settle('destroy');
        total += 4 + pre;
        if (total > PARSER_ANSWER_MAX_BYTES) return run.settle('destroy');
        left = pre;
        pre = preBytes = 0;
      }
    }
    relayed += chunk.length;
    if (!sock.write(chunk)) {
      child.stdout!.pause();
      sock.once('drain', () => child.stdout!.resume());
    }
  });
  child.stdin?.on('error', () => undefined);

  // The body: the header frame, the length prefix, then the bytes as they arrive. The read deadline ends when the last byte is read.
  if (child.stdin) {
    const stdin = child.stdin;
    void (async () => {
      // SC12: the child must have made itself the OOM victim before it gets a byte; else it is killed and answered parser_crashed.
      if (!(await oomReady(child, () => run.settled))) return run.settle(null);
      const prefix = Buffer.alloc(4);
      prefix.writeUInt32BE(bodyLen);
      stdin.write(encodeFrame(encodeJson(header)));
      stdin.write(prefix);
      try {
        for await (const c of reader.stream(bodyLen)) {
          // An answer that ends early leaves the rest of the body to be read and dropped, so the worker's send is never reset; the
          // connection deadline still bounds it.
          if (run.settled) continue;
          // A full pipe waits for drain; a pipe the child has closed is not waited on, and a request that ends meanwhile wakes it.
          if (!stdin.write(c) && !stdin.destroyed) {
            await new Promise<void>((r) => {
              stdin.once('drain', r);
              stdin.once('close', r);
              wake = r;
            });
          }
        }
        bodyRead();
        stdin.end();
      } catch {
        bodyRead();
        // The worker stopped sending: there is no request to answer.
        run.settle('destroy');
      }
    })();
  }
  return run.done;
}

export async function serve(socketPath: string, opts: ServeOptions = {}): Promise<ParserServer> {
  const script = opts.childScript ?? SHIPPED_CHILD;
  const childDeadlineMs = opts.childDeadlineMs ?? PARSER_CHILD_DEADLINE_MS;
  const readDeadlineMs = opts.readDeadlineMs ?? PARSER_READ_DEADLINE_MS;
  const onResidue =
    opts.onResidue ??
    ((what: string, detail?: Record<string, unknown>) => {
      process.stderr.write(`${JSON.stringify({ msg: 'parser exits 70', reason: what, ...detail })}\n`);
      process.exit(EXIT_RESIDUE);
    });
  const slot = new ChildSlot({
    deadlineMs: childDeadlineMs,
    reapBoundMs: PARSER_REAP_BOUND_MS,
    kill: opts.kill ?? killGroup,
    stuck: (what, detail) => onResidue(what, detail),
  });

  // SC5 (b): on start, the directory is emptied; the socket is then created 0660 with no window (umask 0117 before listen, SC4).
  const dir = dirname(socketPath);
  for (const e of readdirSync(dir)) rmSync(join(dir, e), { recursive: true, force: true });

  let socketIno: number | null = null;
  const pastGroups = new Set<number>();
  const residue = opts.checkResidue ?? residueCheck(socketPath, () => socketIno, () => slot.exempt, pastGroups, opts.processTable);
  const clean = (): boolean => {
    const what = residue();
    if (what === null) return true;
    onResidue(what);
    return false;
  };

  const handle = async (sock: Socket): Promise<void> => {
    const reader = byteReader(sock);
    const deadline = setTimeout(() => sock.destroy(), readDeadlineMs);
    // SC7: one deadline for the whole connection, both directions: a worker that stops reading the answer cannot hold the server. The
    // socket's close kills the child's group (runChild) before the server is free again.
    const connection = setTimeout(() => sock.destroy(), readDeadlineMs + childDeadlineMs);
    sock.once('close', () => clearTimeout(connection));
    let header: ParseHeader | null = null;
    let claimed = false;
    let bodyLen = 0;
    let streaming = false;
    try {
      try {
        header = readHeader(decodeJson(await readFrame(reader, PARSER_HEADER_MAX_BYTES)));
        if (header === null) return void sock.end(answerBytes(NIL_ID, { ok: false, code: 'frame_invalid' }));
        // A request claims the server once its header is read; a second one is answered busy. A ping claims nothing.
        if (header.kind === 'transactions') {
          // A busy connection reads the slot and never writes it (Addendum 4).
          if (!slot.claim()) return void sock.end(answerBytes(header.id, { ok: false, code: 'parser_busy' }));
          claimed = true;
          // The body's length from its prefix alone (SC7); the bytes themselves are never gathered here (Addendum 3).
          const p = await reader.read(4);
          bodyLen = new DataView(p.buffer, p.byteOffset, 4).getUint32(0, false);
          if (bodyLen > PARSER_INPUT_MAX_BYTES) throw new FrameTooLarge(bodyLen);
        }
      } catch (e) {
        const id = header?.id ?? NIL_ID;
        if (e instanceof FrameTooLarge && header !== null) return void sock.end(answerBytes(id, { ok: false, code: 'input_too_large' }));
        if (e instanceof FrameTooLarge || e instanceof FrameInvalid) return void sock.end(answerBytes(id, { ok: false, code: 'frame_invalid' }));
        return void sock.destroy();
      }
      // A ping is its header alone.
      if (header.kind === 'ping') {
        if (clean()) sock.end(pong(header.id));
        return;
      }
      if (!isParserFormat(header.format)) return void sock.end(answerBytes(header.id, { ok: false, code: 'unknown_format' }));
      if (!clean()) return void sock.destroy();
      streaming = true;
      await runChild(slot, script, header, bodyLen, reader, sock, () => clearTimeout(deadline), (pid) => pastGroups.add(pid));
      // SC5 (c): nothing of the request is kept; the answer was relayed as it came.
    } finally {
      if (!streaming) clearTimeout(deadline);
      // A request that ended before its child gives its claim back; once a child ran, only the slot frees itself (Addendum 4).
      if (claimed && !streaming) slot.release();
    }
  };

  const open = new Set<Socket>();
  const server = createServer((sock) => {
    open.add(sock);
    sock.on('close', () => open.delete(sock));
    sock.on('error', () => undefined);
    handle(sock).catch(() => sock.destroy());
  });
  const prev = process.umask(0o117);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(socketPath, () => resolve());
    });
  } finally {
    process.umask(prev);
  }
  socketIno = statSync(socketPath).ino;
  return {
    server,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const s of open) s.destroy();
        if (slot.live !== null) killGroup(slot.live);
      }),
  };
}
