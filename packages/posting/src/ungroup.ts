// Ungroup on the Posted list (POLY-222 ruling §4). The route calls this, so the read's `ungroupable` and the route share one pairing and one cleaner.
import type { Tx } from '@poly/db';
import { type ImportUngroupBody, type ImportUngrouped } from '@poly/ledger';

export async function ungroupEntry(tx: Tx, entityId: string, entryId: string, body: ImportUngroupBody): Promise<ImportUngrouped> {
  void tx;
  void entityId;
  void entryId;
  void body;
  throw new Error('ungroupEntry: not built');
}
