// Ungroup on the Posted list (POLY-222 ruling §4). The route calls this, so the read's `ungroupable` and the route share one pairing and one cleaner.
import type { Tx } from '@poly/db';
import { ungroupImportEntry, type ImportUngroupBody, type ImportUngrouped } from '@poly/ledger';
import { payeeOf } from './list.ts';

export function ungroupEntry(tx: Tx, entityId: string, entryId: string, body: ImportUngroupBody): Promise<ImportUngrouped> {
  return ungroupImportEntry(tx, entityId, entryId, body, payeeOf);
}
