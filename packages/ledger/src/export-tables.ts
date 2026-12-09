// The export's table list (POLY-110 ruling R3, A1): derived from the catalog, never typed. Every relation of public and app that has an
// entity_id column, minus the export's named exclusions; the columns are those the caller's role may SELECT, minus the named never-export list.
// The purge (POLY-114) shares `entityTables` and keeps its own exclusion list.
import { sql, type Tx } from '@poly/db';
import lists from '../export/lists.json' with { type: 'json' };

export interface ExportTable {
  /** `schema.table` */
  name: string;
  schema: string;
  table: string;
  /** Granted columns, minus the never-export list, in column order. */
  columns: string[];
  /** Primary key columns, in key order. */
  key: string[];
}

export const EXCLUDED_TABLES: readonly string[] = lists.excludedTables.map((e) => e.table);
export const NEVER_EXPORT: readonly { table: string; column: string }[] = lists.neverExport as { table: string; column: string }[];

/** Every relation of public and app with an entity_id column, whatever its row-level security says (A1). Sorted by name. */
export async function entityTables(tx: Tx): Promise<string[]> {
  const res = await tx.execute<{ name: string }>(sql`
    SELECT n.nspname || '.' || c.relname AS name
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'app') AND c.relkind IN ('r', 'p')
       AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'entity_id' AND a.attnum > 0 AND NOT a.attisdropped)
     ORDER BY 1`);
  return res.rows.map((r) => r.name);
}

/** The exported tables with their columns and keys, read at run time: a table or a granted column that arrives later is picked up with no edit here. */
export async function exportTables(tx: Tx): Promise<ExportTable[]> {
  const names = (await entityTables(tx)).filter((t) => !EXCLUDED_TABLES.includes(t));
  const out: ExportTable[] = [];
  for (const name of names) {
    const [schema, table] = name.split('.') as [string, string];
    const cols = await tx.execute<{ attname: string }>(sql`
      SELECT a.attname
        FROM pg_catalog.pg_attribute a
       WHERE a.attrelid = (${name})::pg_catalog.regclass AND a.attnum > 0 AND NOT a.attisdropped
         AND pg_catalog.has_column_privilege(pg_catalog.current_user(), a.attrelid, a.attnum, 'SELECT')
       ORDER BY a.attnum`);
    const key = await tx.execute<{ attname: string }>(sql`
      SELECT a.attname
        FROM pg_catalog.pg_index i
        CROSS JOIN LATERAL pg_catalog.unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
       WHERE i.indrelid = (${name})::pg_catalog.regclass AND i.indisprimary
       ORDER BY k.ord`);
    out.push({
      name,
      schema,
      table,
      columns: cols.rows.map((r) => r.attname).filter((c) => !NEVER_EXPORT.some((n) => n.table === name && n.column === c)),
      key: key.rows.map((r) => r.attname),
    });
  }
  return out;
}
