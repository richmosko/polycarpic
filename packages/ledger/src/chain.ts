// The head of an entity's hash chain (POLY-109 ruling §6; ARCH's ledger.head(entity)). One read on the caller's transaction, under the
// caller's row-level security: an entity the caller holds no role on answers like one that does not exist.
import { sql, type Tx } from '@poly/db';

export interface ChainHead {
  /** bigint as text */
  journalNumber: string;
  /** 64 lowercase hex characters */
  entryHash: string;
  algVersion: number;
}

/** Null when the entity has no posted entry, or the caller cannot see it. */
export async function head(tx: Tx, entityId: string): Promise<ChainHead | null> {
  const res = await tx.execute<{ number: string; hash: string; alg: number }>(sql`
    SELECT h.journal_number::text AS number, encode(h.entry_hash, 'hex') AS hash, h.alg_version AS alg
      FROM public.entity_journal_counter c
      JOIN public.journal_chain h ON h.entity_id = c.entity_id AND h.journal_number = c.head_number
     WHERE c.entity_id = ${entityId}::uuid`);
  const row = res.rows[0];
  return row ? { journalNumber: row.number, entryHash: row.hash, algVersion: Number(row.alg) } : null;
}
