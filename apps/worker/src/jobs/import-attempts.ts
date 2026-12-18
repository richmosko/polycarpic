// The import poll's attempt log (POLY-204 SC6, ruled in its first form). A run is recorded before it calls the provider, whatever follows, so
// a failure whose batch cannot be recorded still counts against the gap and the allowance. In memory, per worker process: the database's
// batches stay the source (a fresh worker reads them); this is a floor only, and a restart empties it.
export interface AttemptLog {
  /** One attempt on the connection at `at`. */
  record(connectionId: string, at: Date): void;
  /** The connection's `n`-th latest attempt (1 = the latest); null when it has fewer than `n` or `n < 1`. */
  latest(connectionId: string, n: number): Date | null;
}

/** Keeps each connection's last `keep` attempts (the largest declared `perDay` is enough). */
export function createAttemptLog(keep = 64): AttemptLog {
  const byConnection = new Map<string, Date[]>();
  return {
    record(connectionId, at) {
      const list = byConnection.get(connectionId) ?? [];
      list.unshift(at);
      list.sort((a, b) => b.getTime() - a.getTime());
      if (list.length > keep) list.length = keep;
      byConnection.set(connectionId, list);
    },
    latest(connectionId, n) {
      if (n < 1) return null;
      return byConnection.get(connectionId)?.[n - 1] ?? null;
    },
  };
}

/** The later of two times; null only when both are. */
export const later = (a: Date | null, b: Date | null): Date | null => (a === null ? b : b === null ? a : a.getTime() >= b.getTime() ? a : b);

/** The worker process's one log, shared by every tick. */
export const jobAttempts: AttemptLog = createAttemptLog();
