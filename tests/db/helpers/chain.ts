// POLY-109 test seam for the chain files. Reads as superuser; the expected hashes come from chain-encoder.ts over the stored rows, with the
// date and timestamp text built here in TypeScript from numbers, so no SQL text form of the build is copied.
import { must } from './pg';
import { dateText, link, seed, timestampText, type Row } from './chain-encoder';

export type ChainRow = { number: number; entryId: string; prevHash: string; entryHash: string; algVersion: number };
export type Head = { lastNumber: number; headNumber: number; headHash: string | null };

/** The entity's chain rows in journal number order, hashes as lowercase hex. */
export const chainOf = (db: string, entity: string): ChainRow[] =>
  must(`SELECT journal_number, entry_id, encode(prev_hash, 'hex'), encode(entry_hash, 'hex'), alg_version
    FROM public.journal_chain WHERE entity_id = '${entity}' ORDER BY journal_number`, db).rows
    .map((r) => ({ number: Number(r[0]), entryId: r[1]!, prevHash: r[2]!, entryHash: r[3]!, algVersion: Number(r[4]) }));

/** The counter row: last_number (the stamp's) and the chain head. */
export function headOf(db: string, entity: string): Head {
  const r = must(`SELECT last_number, head_number, encode(head_hash, 'hex') FROM public.entity_journal_counter WHERE entity_id = '${entity}'`, db).rows[0];
  if (!r) throw new Error(`no counter row for ${entity}`);
  return { lastNumber: Number(r[0]), headNumber: Number(r[1]), headHash: r[2] || null };
}

/** One stored entry and its lines as canonical text values. */
export function storedEntry(db: string, entryId: string): { entry: Row; lines: Row[] } {
  const json = (sql: string) => must(sql, db).rows.map((r) => JSON.parse(r[0]!) as Record<string, string | null>);
  const e = json(`SELECT json_build_object('entity_id', entity_id::text, 'journal_number', journal_number::text, 'id', id::text,
      'days', (posting_date - DATE '1970-01-01')::text, 'description', description, 'actor_kind', actor_kind, 'actor_id', actor_id::text,
      'reverses_entry_id', reverses_entry_id::text, 'replaces_entry_id', replaces_entry_id::text, 'source_ref', source_ref,
      'micros', (extract(epoch FROM created_at) * 1000000)::bigint::text)::text FROM public.journal_entry WHERE id = '${entryId}'`)[0];
  if (!e) throw new Error(`no entry ${entryId}`);
  const { days, micros, ...rest } = e;
  const entry: Row = { ...rest, posting_date: dateText(Number(days)), created_at: timestampText(BigInt(micros!)) };
  const lines = json(`SELECT json_build_object('line_no', line_no::text, 'id', id::text, 'entry_id', entry_id::text, 'entity_id', entity_id::text,
      'account_id', account_id::text, 'currency', currency, 'native_amount', native_amount::text, 'base_amount', base_amount::text,
      'fx_rate', fx_rate::text, 'memo', memo)::text FROM public.journal_line WHERE entry_id = '${entryId}' ORDER BY line_no`);
  return { entry, lines };
}

/** The hash a correct build stores for this entry on top of `prevHex`. */
export function expectedHash(db: string, entryId: string, prevHex: string): string {
  const { entry, lines } = storedEntry(db, entryId);
  return link(Buffer.from(prevHex, 'hex'), entry, lines).toString('hex');
}
export const seedHex = (entity: string): string => seed(entity).toString('hex');

const LEDGER_TABLES = ['public.journal_entry', 'public.journal_line', 'public.journal_chain', 'public.entity_journal_counter'];
const tableList = (tables: string[]) => `ARRAY[${tables.map((t) => `'${t}'::regclass`).join(', ')}]`;
/**
 * A superuser edit behind every guard: the named tables' user triggers (ENABLE ALWAYS included) off, foreign keys off (replica mode), `sql`
 * run, then every trigger put back as it was, all in one transaction. Returns the psql rows of `sql`. A caller proves the fault landed
 * (a row read back, or RETURNING) before it asserts any detection.
 */
export function tamper(db: string, sql: string, tables: string[] = LEDGER_TABLES): string[][] {
  const restore = must(`SELECT format('ALTER TABLE %s %s TRIGGER %I;', t.tgrelid::regclass, CASE t.tgenabled WHEN 'A' THEN 'ENABLE ALWAYS' WHEN 'R' THEN 'ENABLE REPLICA' WHEN 'D' THEN 'DISABLE' ELSE 'ENABLE' END, t.tgname)
    FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = ANY (${tableList(tables)})`, db).rows.map((r) => r[0]!);
  return must(`BEGIN;
${tables.map((t) => `ALTER TABLE ${t} DISABLE TRIGGER USER;`).join('\n')}
SET LOCAL session_replication_role = replica;
${sql};
SET LOCAL session_replication_role = origin;
${restore.join('\n')}
COMMIT;`, db).rows;
}
/** The trigger states of the four ledger tables, for a "tamper put everything back" check. */
export const triggerStates = (db: string): string[] =>
  must(`SELECT t.tgrelid::regclass::text || ':' || t.tgname || ':' || t.tgenabled::text FROM pg_trigger t WHERE NOT t.tgisinternal
    AND t.tgrelid = ANY (${tableList(LEDGER_TABLES)}) ORDER BY 1`, db).rows.map((r) => r[0]!);

/** The whole chain a correct build holds for these entry ids, in this order from the seed. */
export function expectedChain(db: string, entity: string, entryIds: string[]): ChainRow[] {
  let prev = seedHex(entity);
  return entryIds.map((entryId, i) => {
    const entryHash = expectedHash(db, entryId, prev);
    const row = { number: i + 1, entryId, prevHash: prev, entryHash, algVersion: 1 };
    prev = entryHash;
    return row;
  });
}
