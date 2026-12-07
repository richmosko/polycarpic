// The small reads the list and the writes share.
import { sql, type Tx } from '@poly/db';
import type { Rule } from './rules.ts';

export const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** The caller's reach on the entity, from the database. */
export async function roleOf(tx: Tx, entityId: string): Promise<{ member: boolean; manager: boolean }> {
  const res = await tx.execute<{ member: boolean; manager: boolean }>(
    sql`SELECT coalesce(app.has_role(${entityId}::uuid, 'viewer'), false) AS member, coalesce(app.has_role(${entityId}::uuid, 'manager'), false) AS manager`,
  );
  return res.rows[0]!;
}

export async function rulesOf(tx: Tx, entityId: string): Promise<Rule[]> {
  const res = await tx.execute<{ id: string; version: number; match_kind: Rule['matchKind']; pattern: string; offset_account_id: string; created_at: string; source_payee: string | null }>(sql`
    SELECT r.id, r.version, r.match_kind, r.pattern, r.offset_account_id,
           to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at, s.payee AS source_payee
      FROM public.rule r
      LEFT JOIN public.raw_transaction s ON s.entity_id = r.entity_id AND s.id = r.source_raw_transaction_id
     WHERE r.entity_id = ${entityId}::uuid`);
  return res.rows.map((r) => ({ id: r.id, version: r.version, matchKind: r.match_kind, pattern: r.pattern, accountId: r.offset_account_id, createdAt: r.created_at, sourcePayee: r.source_payee }));
}
