// POLY-194 N34 (seceng A5): the one read the unlinking re-read calls. It reads the connections list and nothing else: no write, no other route. The
// re-read module takes any function, so this is the file that keeps "GET only" true; its test calls it against a recording fetch and checks the
// imports of this file.
import { readConnections } from './api';
import type { Connection, ConnectionsView } from './types';

export type UnlinkRead = {
  /** The entity whose list is read; null when the page has none. */
  entity: () => string | null;
  /** The list on screen now: the connections that are unlinking are the ones to watch. */
  current: () => ConnectionsView | null;
  /** A list that was read replaces the one on screen. */
  apply: (view: ConnectionsView) => void;
  /** A connection that was unlinking is now unlinked. */
  onunlinked: (c: Connection) => void;
  fetcher?: typeof fetch;
};

/** The function handed to the re-read: true while a connection is still unlinking. */
export function unlinkRead(o: UnlinkRead): () => Promise<boolean> {
  return async () => {
    const entity = o.entity();
    if (!entity) return false;
    const before = new Set((o.current()?.connections ?? []).filter((c) => c.state === 'unlinking').map((c) => c.id));
    const next = await readConnections(entity, o.fetcher);
    if (!next) return false;
    o.apply(next);
    for (const c of next.connections) if (before.has(c.id) && c.state === 'unlinked') o.onunlinked(c);
    return next.connections.some((c) => c.state === 'unlinking');
  };
}
