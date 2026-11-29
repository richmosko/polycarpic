// The cap on concurrent password hashes (POLY-170 ruling R1-R3; seceng H1-H15, H22). Each scrypt run takes about 32 MiB of the
// container's memory, so every one, on every path, goes through this module. It is the only own file that imports the library's hash
// functions. Nothing derived from a password, an address or a request body goes into a log line or an error.
// The state is in this process: the sign-in service is one Node process per container.
import { AsyncLocalStorage } from 'node:async_hooks';
import { tryGetCurrentAuthEndpointContext } from '@better-auth/core/context';
import { APIError } from 'better-auth/api';
import { hashPassword, verifyPassword } from 'better-auth/crypto';

/** Scrypt runs at once. */
export const HASH_CAP = 2;
/** Requests that may be admitted beyond the cap, to wait for a run slot. HASH_CAP + HASH_QUEUE stays 4 under the auth pool's size. */
export const HASH_QUEUE = 4;
/** Places (running or waiting) one client address may hold (H15). */
export const HASH_PER_ADDRESS = 2;
/** The longest a run waits for a slot. */
export const HASH_WAIT_MS = 2000;
/** Fixed, never computed from load (H8). */
export const HASH_RETRY_AFTER_S = 2;
const LOG_EVERY_MS = 60_000;

const BUSY = 'AUTH_BUSY';
/** Marks a refusal thrown inside the library, so the handler answers it with busyResponse(). It never leaves the process. */
export const BUSY_HEADER = 'x-poly-busy';

/** The one busy answer, the same bytes wherever the request was refused (H8, H9). */
export function busyResponse(): Response {
  return new Response(JSON.stringify({ code: BUSY, message: BUSY }), {
    status: 503,
    headers: { 'content-type': 'application/json', 'retry-after': String(HASH_RETRY_AFTER_S), 'cache-control': 'no-store' },
  });
}

const busyError = (): APIError => new APIError('SERVICE_UNAVAILABLE', { code: BUSY, message: BUSY }, { [BUSY_HEADER]: '1' });

type Reason = 'queue_full' | 'deadline' | 'per_address';
type Log = (event: string, fields: Record<string, unknown>) => void;
const stderrLog: Log = (event, fields) => console.error(JSON.stringify({ event, ...fields }));

export interface HashLimiterOptions {
  cap?: number;
  queue?: number;
  perAddress?: number;
  waitMs?: number;
  /** The runs being limited: the library's own, so the stored format is unchanged. Tests pass stand-ins. */
  hash?: (password: string) => Promise<string>;
  verify?: (data: { hash: string; password: string }) => Promise<boolean>;
  log?: Log;
}

/** One request's place. */
export interface HashTicket {
  /** Gives the place back. Safe to call more than once. */
  release(): void;
}

interface Held extends HashTicket {
  readonly signal: AbortSignal | undefined;
  released: boolean;
  /**
   * The ticket's last run while one is under way. Its runs go one after another, so a ticket never holds two slots or two places in
   * the wait.
   */
  tail: Promise<unknown> | undefined;
}

interface Waiter {
  readonly until: number;
  start(): void;
  expire(): void;
}

export function createHashLimiter(options: HashLimiterOptions = {}) {
  const { cap = HASH_CAP, queue = HASH_QUEUE, perAddress = HASH_PER_ADDRESS, waitMs = HASH_WAIT_MS } = options;
  const inner = { hash: options.hash ?? hashPassword, verify: options.verify ?? verifyPassword };
  let log = options.log ?? stderrLog;

  const held = new AsyncLocalStorage<Held>();
  const byKey = new Map<string, number>();
  const waiters: Waiter[] = [];
  let tickets = 0;
  let active = 0;

  // H22: one line for each window that had a refusal.
  const refusals: Record<Reason, number> = { queue_full: 0, deadline: 0, per_address: 0 };
  let peakWaiting = 0;
  let logTimer: NodeJS.Timeout | undefined;
  function refused(reason: Reason): void {
    refusals[reason]++;
    if (logTimer) return;
    logTimer = setTimeout(() => {
      logTimer = undefined;
      log('auth.busy', { ...refusals, peak_waiting: peakWaiting });
      refusals.queue_full = refusals.deadline = refusals.per_address = 0;
      peakWaiting = waiters.length;
    }, LOG_EVERY_MS);
    logTimer.unref();
  }

  function take(key: string, signal: AbortSignal | undefined): Held | null {
    const mine = byKey.get(key) ?? 0;
    if (mine >= perAddress) {
      refused('per_address');
      return null;
    }
    if (tickets >= cap + queue) {
      refused('queue_full');
      return null;
    }
    tickets++;
    byKey.set(key, mine + 1);
    const ticket: Held = {
      signal,
      released: false,
      tail: undefined,
      release() {
        if (ticket.released) return;
        ticket.released = true;
        tickets--;
        const left = byKey.get(key)! - 1;
        if (left === 0) byKey.delete(key);
        else byKey.set(key, left);
      },
    };
    return ticket;
  }

  /**
   * Takes a run slot, first come, first served: null when one was free and is now held, otherwise a promise that resolves holding it.
   * A refused or abandoned wait never runs later (H11).
   */
  function slot(ticket: Held): Promise<void> | null {
    const { signal } = ticket;
    if (signal?.aborted) {
      ticket.release();
      throw busyError();
    }
    if (active < cap && waiters.length === 0) {
      active++;
      return null;
    }
    return new Promise((resolve, reject) => {
      const leave = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', gone);
        const at = waiters.indexOf(waiter);
        if (at >= 0) waiters.splice(at, 1);
      };
      const waiter: Waiter = {
        until: performance.now() + waitMs,
        start() {
          leave();
          active++;
          resolve();
        },
        expire() {
          leave();
          refused('deadline');
          reject(busyError());
        },
      };
      // The client went away: its place is free at once. Not a refusal of ours, so it is not counted.
      const gone = (): void => {
        leave();
        ticket.release();
        reject(busyError());
      };
      const timer = setTimeout(() => waiter.expire(), waitMs);
      signal?.addEventListener('abort', gone, { once: true });
      waiters.push(waiter);
      peakWaiting = Math.max(peakWaiting, waiters.length);
    });
  }

  function freeSlot(): void {
    active--;
    while (active < cap && waiters.length > 0) {
      const next = waiters[0]!;
      // A timer that is late (a busy event loop) must not let an expired wait run.
      if (performance.now() >= next.until) next.expire();
      else next.start();
    }
  }

  function inSlot<T>(ticket: Held, op: () => Promise<T>): Promise<T> {
    // With a slot free and no earlier run of this ticket under way, the run starts at once.
    const start = async (): Promise<T> => {
      const wait = slot(ticket);
      if (wait) await wait;
      try {
        return await op();
      } finally {
        freeSlot();
      }
    };
    const result = ticket.tail ? ticket.tail.then(start) : start();
    const settled: Promise<void> = result.then(done, done);
    function done(): void {
      if (ticket.tail === settled) ticket.tail = undefined;
    }
    ticket.tail = settled;
    return result;
  }

  async function limited<T>(op: () => Promise<T>): Promise<T> {
    const mine = held.getStore();
    // A request whose client left stays refused: it does not come back as a new request below.
    if (mine?.signal?.aborted) throw busyError();
    if (mine && !mine.released) return inSlot(mine, op);
    // A run no ticket covers (a route the marks missed, or a call outside a request). The bound holds whatever the marks say.
    const route = tryGetCurrentAuthEndpointContext()?.path;
    log('auth.hash_unadmitted', route ? { route } : {});
    const own = take('unadmitted', undefined);
    if (!own) throw busyError();
    try {
      return await inSlot(own, op);
    } finally {
      own.release();
    }
  }

  return {
    /** A place for one request from `key`, or null: answer busyResponse(). `signal` fires when the client goes away. */
    admit: (key: string, signal?: AbortSignal): HashTicket | null => take(key, signal),
    /** Runs fn with this limiter's `ticket`: every hash inside it counts against that place. */
    withTicket: <T>(ticket: HashTicket, fn: () => T): T => held.run(ticket as Held, fn),
    hash: (password: string): Promise<string> => limited(() => inner.hash(password)),
    verify: (data: { hash: string; password: string }): Promise<boolean> => limited(() => inner.verify(data)),
    stats: (): { tickets: number; running: number; waiting: number } => ({ tickets, running: active, waiting: waiters.length }),
    /** Where this limiter's lines go. */
    logTo(next: Log): void {
      log = next;
    },
  };
}

export type HashLimiter = ReturnType<typeof createHashLimiter>;

/** The process's own limiter: memory is the process's, so every instance of the service in it shares this one. */
export const processHashLimiter: HashLimiter = createHashLimiter();
