// The parser child's lifecycle as one state machine (POLY-196 ruling Addendum 4 @ e628fb385). ChildSlot is the only writer of `live`,
// `busy` and a child's timers; handle() asks it and never clears it. Two facts drive it: `exited` (the child's 'exit': libuv has reaped it,
// or a spawn 'error' with no pid) and `settled` (the answer is over). Node emits 'close' only after 'exit'; stdout's end may come either side.
import type { EventEmitter } from 'node:events';

/** How an answer ends: a refusal code sent at a frame boundary, `destroy` (the socket is destroyed), or null (judged by what was relayed). */
export type Settle = string | 'destroy' | null;

/**
 * `free`: no request. `claimed`: a request's header is read and the server is reserved, before its child (Addendum 4 adds it to the table:
 * busy is claimed at the header, ruling §5). `running`, `killing`, `draining`: as the Addendum 4 table.
 */
export type SlotState = 'free' | 'claimed' | 'running' | 'killing' | 'draining';

/** What the slot needs of a child: its pid and its 'exit', 'close' and 'error' events. */
export interface SlotChild extends EventEmitter {
  readonly pid?: number | undefined;
}

export interface SlotOptions {
  deadlineMs: number;
  reapBoundMs: number;
  /** SIGKILL to the child's process group; ESRCH is fine. */
  kill: (pid: number) => void;
  /** Exit 70 with its reason (`unreaped`, `busy`) and fixed-field evidence. */
  stuck: (what: 'unreaped' | 'busy', detail: Record<string, unknown>) => void;
}

/** One request's run, as the slot drives it: `answer` ends the worker's answer once, `done` resolves when the slot is Free again. */
export interface Run {
  settle(x: Settle): void;
  readonly settled: boolean;
  readonly done: Promise<void>;
}

export class ChildSlot {
  #state: SlotState = 'free';
  #live: number | null = null;
  readonly #o: SlotOptions;
  constructor(o: SlotOptions) {
    this.#o = o;
  }

  get state(): SlotState {
    return this.#state;
  }
  /** The pid the residue scan exempts; null in Free and Claimed. */
  get live(): number | null {
    return this.#live;
  }
  /**
   * The pid a ping's residue scan exempts (SC5 "Live-child exemption" @ bbea08dc6): the child only while it has not exited (Running,
   * Killing). Once exited (Draining, Free) its pid is reaped and may be reused, so nothing is exempt.
   */
  get exempt(): number | null {
    return this.#state === 'running' || this.#state === 'killing' ? this.#live : null;
  }
  get busy(): boolean {
    return this.#state !== 'free';
  }

  /** Free → Claimed. False when busy (the caller answers parser_busy and never touches the slot again). */
  claim(): boolean {
    if (this.#state !== 'free') return false;
    this.#state = 'claimed';
    return true;
  }

  /** Claimed → Free, for a request that ends before its child (unknown format, residue, a read error). No-op in any other state. */
  release(): void {
    if (this.#state === 'claimed') this.#state = 'free';
  }

  /**
   * Claimed → Running for `child`. `answer` is called exactly once, by settle, with how the answer ends. The child's events are wired here;
   * the caller reports the rest (socket close, over cap, body read error, oom not ready) through the returned settle.
   */
  run(child: SlotChild, answer: (x: Settle) => void): Run {
    if (this.#state !== 'claimed') throw new Error(`ChildSlot.run in state ${this.#state}`);
    const o = this.#o;
    let exited = false;
    let settled = false;
    let deadline: NodeJS.Timeout | undefined;
    let busyBound: NodeJS.Timeout | undefined;
    let reapBound: NodeJS.Timeout | undefined;
    let resolve!: () => void;
    const done = new Promise<void>((r) => (resolve = r));
    const evidence = (): Record<string, unknown> => ({ child: child.pid ?? null, state: this.#state, exited, settled });

    // → Free: the only lines that clear the timers, `live` and `busy`.
    const free = (): void => {
      clearTimeout(deadline);
      clearTimeout(busyBound);
      clearTimeout(reapBound);
      this.#live = null;
      this.#state = 'free';
      resolve();
    };
    const settle = (x: Settle): void => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      answer(x);
      if (exited) return free();
      // Killing: the group is sent SIGKILL and the reap bound is armed, once, here only.
      this.#state = 'killing';
      if (child.pid !== undefined) o.kill(child.pid);
      reapBound = setTimeout(() => o.stuck('unreaped', evidence()), o.reapBoundMs);
    };
    const exit = (): void => {
      if (exited) return;
      exited = true;
      // Strays left in the child's group go with it.
      if (child.pid !== undefined) o.kill(child.pid);
      clearTimeout(reapBound);
      if (settled) return free();
      // Draining: the answer may still be in the pipe; the child deadline is kept.
      this.#state = 'draining';
    };

    if (child.pid === undefined) {
      // A spawn that failed: no process to wait for.
      this.#state = 'running';
      child.once('error', () => undefined);
      exited = true;
      settle(null);
      return { settle, get settled() { return settled; }, done };
    }
    this.#state = 'running';
    this.#live = child.pid;
    deadline = setTimeout(() => settle('parser_timeout'), o.deadlineMs);
    busyBound = setTimeout(() => o.stuck('busy', evidence()), o.deadlineMs + o.reapBoundMs);
    child.once('exit', exit);
    child.once('close', () => settle(null));
    child.on('error', () => undefined);
    return { settle, get settled() { return settled; }, done };
  }
}
