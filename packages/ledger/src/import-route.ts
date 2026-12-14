// The only caller of `app.route_import_drafts` (POLY-222 ruling §3.2; layers.json reservedLiterals). The definer moves the named drafts of an
// import original onto its successor written in this transaction, as a manager of the entity, and refuses anything else (migration 0057).
import { sql, type Tx } from '@poly/db';

/** Move `draftIds` (1 to 200, distinct) from the original onto `successorId`. Returns the count moved, which equals the count named. */
export async function routeImportDrafts(tx: Tx, successorId: string, draftIds: readonly string[]): Promise<number> {
  const res = await tx.execute<{ n: number }>(sql`
    SELECT app.route_import_drafts(${successorId}::uuid, ARRAY[${sql.join(draftIds.map((d) => sql`${d}::uuid`), sql`, `)}]::uuid[]) AS n`);
  return Number(res.rows[0]!.n);
}
