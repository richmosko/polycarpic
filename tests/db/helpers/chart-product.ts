// A category made through the product path. Kept apart from helpers/chart.ts so that file stays SQL-only: the auth area's tests reach it through
// helpers/locked.ts and must not pull packages/ledger into their import closure (tests/ci/db-filter-imports).
import type { Tx } from './ledger';

/** A category through createAccount of @poly/ledger (POLY-210 ruling §8 POST …/accounts; createCategory is gone): (tx, entityId, { parentId, name, taxTag }) -> { id, number }; refusals are LedgerInputError codes. */
export async function createCategory(tx: Tx, entity: string, i: { parentId: string; name: string; taxTag: string }): Promise<{ id: string; number: string }> {
  const m: any = await import('../../../packages/ledger/src/index.ts');
  return m.createAccount(tx, entity, i);
}
