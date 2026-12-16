// Header search's in-flight slots (POLY-225 ruling §4 and §6 clarifications, seceng SC5). The app pool is 10 connections shared by every
// route, so search holds at most 1 per account and 3 in the process. Waiting happens here, in memory, before a connection is taken: a queue
// never holds the pool. Per account, 1 running and at most 3 waiting; process-wide, 3 running and at most 20 waiting; first in, first out.
// A waiting request whose signal aborts leaves the queue and never runs. A running one is not cancelled (the 3 s timeout bounds it). One web
// process: a restart empties it.

export interface SlotLimits {
  perAccount: number;
  perAccountWaiting: number;
  process: number;
  processWaiting: number;
}
export const SLOT_LIMITS: SlotLimits = { perAccount: 1, perAccountWaiting: 3, process: 3, processWaiting: 20 };

/** `too_many`: the account already holds its 1 running and 3 waiting (429). `busy`: the process queue is full (503). */
export class SearchSlotRefused extends Error {
  readonly code: 'too_many' | 'busy';
  constructor(code: 'too_many' | 'busy') {
    super(`search slot refused: ${code}`);
    this.name = 'SearchSlotRefused';
    this.code = code;
  }
}

type Waiter = { account: string; start: () => void };

export function createSearchSlots(limits: SlotLimits = SLOT_LIMITS) {
  const running = new Map<string, number>();
  const waitingOf = new Map<string, number>();
  const queue: Waiter[] = [];
  let total = 0;
  const bump = (m: Map<string, number>, k: string, by: number) => {
    const n = (m.get(k) ?? 0) + by;
    if (n === 0) m.delete(k);
    else m.set(k, n);
  };
  const free = (account: string) => (running.get(account) ?? 0) < limits.perAccount && total < limits.process;
  const take = (account: string) => {
    bump(running, account, 1);
    total += 1;
  };
  /** Starts every waiter that may run now, oldest first; a waiter held by its own account does not hold back another account's. */
  const dispatch = () => {
    for (let i = 0; i < queue.length && total < limits.process; ) {
      const w = queue[i]!;
      if (!free(w.account)) {
        i += 1;
        continue;
      }
      queue.splice(i, 1);
      bump(waitingOf, w.account, -1);
      take(w.account);
      w.start();
    }
  };
  const release = (account: string) => {
    bump(running, account, -1);
    total -= 1;
    dispatch();
  };
  /** Resolves once the request holds a slot; dispatch() runs at every change, so a free account here passes no one. */
  const acquire = (account: string, signal: AbortSignal): Promise<void> => {
    if (signal.aborted) return Promise.reject(signal.reason);
    const held = (running.get(account) ?? 0) + (waitingOf.get(account) ?? 0);
    if (held >= limits.perAccount + limits.perAccountWaiting) return Promise.reject(new SearchSlotRefused('too_many'));
    if (free(account)) {
      take(account);
      return Promise.resolve();
    }
    if (queue.length >= limits.processWaiting) return Promise.reject(new SearchSlotRefused('busy'));
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const i = queue.indexOf(w);
        if (i < 0) return;
        queue.splice(i, 1);
        bump(waitingOf, account, -1);
        reject(signal.reason);
      };
      const w: Waiter = {
        account,
        start: () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        },
      };
      queue.push(w);
      bump(waitingOf, account, 1);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  };
  return {
    /**
     * Runs `fn` once a slot is free and frees it when `fn` settles. Rejects with SearchSlotRefused, or with `signal.reason` when the signal
     * aborts while waiting; `fn` is then never called.
     */
    async run<T>(account: string, signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
      await acquire(account, signal);
      try {
        return await fn();
      } finally {
        release(account);
      }
    },
    /** Running searches: one account's, or the process's. */
    running(account?: string): number {
      return account === undefined ? total : (running.get(account) ?? 0);
    },
    /** Waiting searches: one account's, or the process's. */
    waiting(account?: string): number {
      return account === undefined ? queue.length : (waitingOf.get(account) ?? 0);
    },
  };
}

export type SearchSlots = ReturnType<typeof createSearchSlots>;
export const searchSlots = createSearchSlots();

/** Read only (ruling §6 clarifications): one account's running and waiting searches in this process. */
export const slotCounts = (accountId: string): { running: number; waiting: number } => ({ running: searchSlots.running(accountId), waiting: searchSlots.waiting(accountId) });
