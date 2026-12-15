// Combine on the Posted list (POLY-223 ruling §4). The route calls this; `PostedRow` is unchanged (D5), so the bar's reasons are computed in the page.
import type { Tx } from '@poly/db';
import { combineImportEntries, type ImportCombineBody, type ImportCombined } from '@poly/ledger';

export function combineEntries(tx: Tx, entityId: string, body: ImportCombineBody): Promise<ImportCombined> {
  return combineImportEntries(tx, entityId, body);
}
