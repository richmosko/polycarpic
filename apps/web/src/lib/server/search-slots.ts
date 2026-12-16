// Header search's in-flight slots (POLY-225 ruling §4, seceng SC5). The app pool is 10 connections shared by every route, so search holds at
// most 1 per account and 3 in the process. Waiting happens here, in memory, before a connection is taken: a queue never holds the pool.
// Per account, 1 running and at most 3 waiting; process-wide, 3 running and at most 20 waiting; first in, first out. A waiting request whose
// signal aborts leaves the queue and never runs. One web process: a restart empties it.
import { HttpError } from '@poly/auth/web';

export interface SlotLimits {
  perAccount: number;
  perAccountWaiting: number;
  process: number;
  processWaiting: number;
}
export const SLOT_LIMITS: SlotLimits = { perAccount: 1, perAccountWaiting: 3, process: 3, processWaiting: 20 };

/** A waiting request's client went away before its turn: it never ran. */
export class SlotAborted extends Error {
  constructor() {
    super('search request aborted while waiting');
    this.name = 'SlotAborted';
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
  const releaser = (account: string) => {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      bump(running, account, -1);
      total -= 1;
      dispatch();
    };
  };
  return {
    /**
     * Resolves with the release once the request may run. 429 `too_many` when the account already holds its 1 running and 3 waiting; 503 `busy`
     * when the process queue is full; SlotAborted when `signal` aborts first.
     */
    acquire(account: string, signal: AbortSignal): Promise<() => void> {
      if (signal.aborted) return Promise.reject(new SlotAborted());
      const held = (running.get(account) ?? 0) + (waitingOf.get(account) ?? 0);
      if (held >= limits.perAccount + limits.perAccountWaiting) return Promise.reject(new HttpError(429, 'too_many'));
      // dispatch() runs at every change, so no waiter could start now: one that is free here goes first without passing anyone.
      if (free(account)) {
        take(account);
        return Promise.resolve(releaser(account));
      }
      if (queue.length >= limits.processWaiting) return Promise.reject(new HttpError(503, 'busy'));
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          const i = queue.indexOf(w);
          if (i < 0) return;
          queue.splice(i, 1);
          bump(waitingOf, account, -1);
          reject(new SlotAborted());
        };
        const w: Waiter = {
          account,
          start: () => {
            signal.removeEventListener('abort', onAbort);
            resolve(releaser(account));
          },
        };
        queue.push(w);
        bump(waitingOf, account, 1);
        signal.addEventListener('abort', onAbort, { once: true });
        dispatch();
      });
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
