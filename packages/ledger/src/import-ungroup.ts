// Ungroup a posted imported entry (POLY-222 ruling §3.4). One transaction: a reversal V of the live `import` entry E, then n ≥ 2 successors, each
// `import`, replacing E, dated as E, in body order. Each holds its group's drafts (moved by app.route_import_drafts), its bank lines copied from E's
// lines paired one to one with those drafts (pairBankLines), and one manager line on the group's category for the negated sum.
import type { Tx } from '@poly/db';

/** The ungroup body: 2 to 200 groups, each 1 to 200 raw transaction ids, a description and a category. Any other field is never read. */
export interface ImportUngroupBody {
  groups: { rawTransactionIds: string[]; description: string; accountId: string }[];
}

/** The reversal and the successors, in group order. */
export interface ImportUngrouped {
  reversal: { entryId: string; journalNumber: string };
  entries: { entryId: string; journalNumber: string }[];
}

/** `bankText` cleans a raw payee as the Posted read does (`payeeOf`); the ledger cannot import the cleaner itself (layers.json). */
export async function ungroupImportEntry(tx: Tx, entityId: string, entryId: string, body: ImportUngroupBody, bankText: (payee: string) => string): Promise<ImportUngrouped> {
  void tx;
  void entityId;
  void entryId;
  void body;
  void bankText;
  throw new Error('ungroupImportEntry: not built');
}
