// POLY-204 ruling §3: the read the Sync now re-read calls while a sync request is pending. Like unlink-read.ts it reads the connections list and
// nothing else (N34: no write, no other route); the timer is unlink-reread.ts's, armed only by the page's mount or a 202 of Sync now.
import { readConnections } from './api';
import type { Batch, ConnectionsView } from './types';

export type SyncRead = {
  entity: () => string | null;
  /** The Sync now presses made on this page that have no result yet: connection id to the request time the server answered. */
  pressed: () => Record<string, string>;
  apply: (view: ConnectionsView) => void;
  /** A press made on this page was answered by a batch: its result line. */
  ondone: (connectionId: string, batch: Batch) => void;
  fetcher?: typeof fetch;
};

/** The function handed to the re-read: true while a connection still has a pending sync request. */
export function syncRead(o: SyncRead): () => Promise<boolean> {
  return async () => {
    const entity = o.entity();
    if (!entity) return false;
    const next = await readConnections(entity, o.fetcher);
    if (!next) return false;
    o.apply(next);
    const pressed = o.pressed();
    for (const c of next.connections) {
      const at = pressed[c.id];
      // R1: a request is answered by a batch that started at or after it; the page shows the result of a finished one only.
      if (at && c.syncRequestedAt === null && c.lastBatch && Date.parse(c.lastBatch.startedAt) >= Date.parse(at)) o.ondone(c.id, c.lastBatch);
    }
    return next.connections.some((c) => c.syncRequestedAt !== null);
  };
}
