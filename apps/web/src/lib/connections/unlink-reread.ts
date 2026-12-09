// POLY-194 N34 (seceng): the one browser file that re-reads the connections list while a revoke runs. A GET extends the idle session, so this is a
// short tail behind a user action and never a source that keeps a session alive by itself:
//   - setTimeout only, never setInterval; it calls only the `read` it is given (the GET of the connections list);
//   - armed from the page's mount or from a 202 of the unlink DELETE (the page calls `arm`), never from its own callback or a data reload;
//   - every 5 s for at most 120 s from the arming that opened the window (24 reads at most); arming again while it runs keeps the deadline;
//   - it stops when `read` says nothing is unlinking, on `stop` (unmount), or at the deadline, and then re-arms only from a new `arm`.
export const REREAD_EVERY_MS = 5_000;
export const REREAD_FOR_MS = 120_000;

export type Reread = { arm: () => void; stop: () => void };

type Clock = { now: () => number; set: (fn: () => void, ms: number) => unknown; clear: (t: unknown) => void };
const real: Clock = { now: () => Date.now(), set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) };

/**
 * `read` fetches the list and answers whether a connection is still unlinking. `onexpired` runs once when the deadline ends the re-read with a
 * connection still unlinking.
 */
export function createReread(read: () => Promise<boolean>, onexpired: () => void, clock: Clock = real): Reread {
  let deadline: number | null = null;
  let timer: unknown = null;
  let running = false;
  let stopped = false;

  const clear = () => {
    if (timer !== null) clock.clear(timer);
    timer = null;
    running = false;
  };
  const next = () => {
    timer = clock.set(() => void tick(), REREAD_EVERY_MS);
  };
  async function tick() {
    timer = null;
    if (stopped || deadline === null) return;
    let more = false;
    try {
      more = await read();
    } catch {
      more = false;
    }
    if (stopped) return;
    if (!more) return clear();
    if (clock.now() >= deadline) {
      clear();
      onexpired();
      return;
    }
    next();
  }

  return {
    arm() {
      if (stopped) return;
      // Arming while a window runs keeps its deadline; a new user action after one ended opens a new window.
      if (running) return;
      deadline = clock.now() + REREAD_FOR_MS;
      running = true;
      next();
    },
    stop() {
      stopped = true;
      clear();
    },
  };
}
