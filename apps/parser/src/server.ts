// The parser sandbox's server (POLY-196 ruling §5, Addendum 2; SECURITY C-98, SC4, SC5, SC7, SC12). It holds no secret, no network and no
// database socket. One request at a time: the header and body are read under one read deadline with both caps checked from the length
// prefix, a fresh child parses, and its one answer frame is relayed. A second connection is answered `parser_busy`; a ping never starts a
// child. Before every child and on every ping the server looks for residue (SC5) and exits 70 on any, so Docker restarts it clean.
import { spawn, type ChildProcess } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  readFrame,
  readHeader,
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
  onResidue?: (what: string) => void;
}

export interface ParserServer {
  server: Server;
  close(): Promise<void>;
}

const answerBytes = (id: string, body: { ok: true; rows: [] } | { ok: false; code: ParserRefusal }): Uint8Array => encodeFrame(encodeJson({ v: 1, id, ...body }));

/** Every process in this pid namespace's /proc, with its ppid and process group. Empty where there is no /proc. */
function processes(): { pid: number; ppid: number; pgid: number }[] {
  let names: string[];
  try {
    names = readdirSync('/proc');
  } catch {
    return [];
  }
  const out: { pid: number; ppid: number; pgid: number }[] = [];
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    try {
      const stat = readFileSync(`/proc/${n}/stat`, 'utf8');
      // pid (comm) state ppid pgrp ...: comm may hold spaces and parens, so split after the last ')'.
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      out.push({ pid: Number(n), ppid: Number(rest[1]), pgid: Number(rest[2]) });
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
 * (ppid 0, the health check) is residue, and so is any SysV or POSIX message-queue object. Outside a container (a test host, where this
 * process has other children) only a process left in a past child's group is residue; the setsid case is proven in the image job. The directory must hold the socket alone.
 */
export function residueCheck(socketPath: string, socketIno: () => number | null, liveChild: () => number | null, pastGroups: ReadonlySet<number>): () => string | null {
  return () => {
    const dir = dirname(socketPath);
    for (const e of readdirSync(dir)) {
      if (e !== basename(socketPath)) return 'dir_entry';
      const ino = socketIno();
      if (ino !== null && lstatSync(join(dir, e)).ino !== ino) return 'dir_entry';
    }
    const live = liveChild();
    const inContainer = process.pid === 1;
    for (const p of processes()) {
      if (p.pid === process.pid || p.pid === live) continue;
      if (inContainer) {
        if (p.ppid !== 0) return 'process';
      } else if (pastGroups.has(p.pgid)) return 'process';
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
const killGroup = (child: ChildProcess): void => {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // ESRCH: the group has ended
  }
};

/** Runs one child over one request; resolves with the bytes to relay (an answer frame, or an over-cap prefix alone). */
function runChild(script: string, deadlineMs: number, header: ParseHeader, body: Uint8Array, started: (child: ChildProcess) => void): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [`--max-old-space-size=${PARSER_CHILD_HEAP_MB}`, '--v8-pool-size=1', '--disallow-code-generation-from-strings', script], {
      env: {},
      cwd: '/',
      detached: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    started(child);
    let settled = false;
    let buf = Buffer.alloc(0);
    let want = -1;
    const done = (bytes: Uint8Array): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup(child);
      resolve(bytes);
    };
    const timer = setTimeout(() => done(answerBytes(header.id, { ok: false, code: 'parser_timeout' })), deadlineMs);
    child.stdout!.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (want < 0 && buf.length >= 4) {
        want = buf.readUInt32BE(0);
        // Over the answer cap: the prefix alone is relayed; the worker refuses it as answer_too_large before reading anything else.
        if (want > PARSER_ANSWER_MAX_BYTES) return done(buf.subarray(0, 4));
      }
      if (want >= 0 && buf.length >= 4 + want) done(buf.subarray(0, 4 + want));
    });
    child.on('error', () => done(answerBytes(header.id, { ok: false, code: 'parser_crashed' })));
    // 'close' comes after stdout has ended, so a complete answer is always taken first.
    child.on('close', () => done(answerBytes(header.id, { ok: false, code: 'parser_crashed' })));
    child.stdin!.on('error', () => undefined);
    child.stdin!.end(Buffer.concat([encodeFrame(encodeJson(header)), encodeFrame(body)]));
  });
}

export async function serve(socketPath: string, opts: ServeOptions = {}): Promise<ParserServer> {
  const script = opts.childScript ?? SHIPPED_CHILD;
  const childDeadlineMs = opts.childDeadlineMs ?? PARSER_CHILD_DEADLINE_MS;
  const readDeadlineMs = opts.readDeadlineMs ?? PARSER_READ_DEADLINE_MS;
  const onResidue = opts.onResidue ?? (() => process.exit(EXIT_RESIDUE));

  // SC5 (b): on start, the directory is emptied; the socket is then created 0660 with no window (umask 0117 before listen, SC4).
  const dir = dirname(socketPath);
  for (const e of readdirSync(dir)) rmSync(join(dir, e), { recursive: true, force: true });

  let busy = false;
  let live: ChildProcess | null = null;
  let socketIno: number | null = null;
  const pastGroups = new Set<number>();
  const residue = opts.checkResidue ?? residueCheck(socketPath, () => socketIno, () => live?.pid ?? null, pastGroups);
  const clean = (): boolean => {
    const what = residue();
    if (what === null) return true;
    onResidue(what);
    return false;
  };

  const handle = async (sock: Socket): Promise<void> => {
    const reader = byteReader(sock);
    const deadline = setTimeout(() => sock.destroy(), readDeadlineMs);
    let header: ParseHeader | null = null;
    let claimed = false;
    let body: Uint8Array;
    try {
      try {
        header = readHeader(decodeJson(await readFrame(reader, PARSER_HEADER_MAX_BYTES)));
        if (header === null) return void sock.end(answerBytes(NIL_ID, { ok: false, code: 'frame_invalid' }));
        // A request claims the server once its header is read; a second one is answered busy. A ping claims nothing.
        if (header.kind === 'transactions') {
          if (busy) return void sock.end(answerBytes(header.id, { ok: false, code: 'parser_busy' }));
          busy = claimed = true;
        }
        // A ping is its header alone; a request's body is the second frame.
        body = header.kind === 'ping' ? new Uint8Array(0) : await readFrame(reader, PARSER_INPUT_MAX_BYTES);
      } catch (e) {
        const id = header?.id ?? NIL_ID;
        if (e instanceof FrameTooLarge && header !== null) return void sock.end(answerBytes(id, { ok: false, code: 'input_too_large' }));
        if (e instanceof FrameTooLarge || e instanceof FrameInvalid) return void sock.end(answerBytes(id, { ok: false, code: 'frame_invalid' }));
        return void sock.destroy();
      } finally {
        clearTimeout(deadline);
      }
      if (header.kind === 'ping') {
        if (clean()) sock.end(answerBytes(header.id, { ok: true, rows: [] }));
        return;
      }
      if (!isParserFormat(header.format)) return void sock.end(answerBytes(header.id, { ok: false, code: 'unknown_format' }));
      if (!clean()) return void sock.destroy();
      const answer = await runChild(script, childDeadlineMs, header, body, (c) => {
        live = c;
        if (c.pid !== undefined) pastGroups.add(c.pid);
      });
      live = null;
      // SC5 (c): nothing of the request is kept; the answer is relayed and dropped.
      sock.end(answer);
    } finally {
      live = null;
      if (claimed) busy = false;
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
        if (live) killGroup(live);
      }),
  };
}
