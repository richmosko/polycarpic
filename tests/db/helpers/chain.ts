// POLY-109 test seam for the chain files (version 2 rows and their link rows since POLY-223). Reads as superuser; the expected hashes come from chain-encoder.ts over the stored rows, with the
// date and timestamp text built here in TypeScript from numbers, so no SQL text form of the build is copied.
import { must } from './pg';
import { ID } from './tenancy';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHAIN_DIR, dateText, link, seed, timestampText, type Row } from './chain-encoder';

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

/** The entry's link rows (POLY-223 §2.1), original ids ascending; [] when it combines nothing. */
export const originalsOf = (db: string, entryId: string): string[] =>
  must(`SELECT original_id::text FROM public.journal_entry_original WHERE entry_id = '${entryId}' ORDER BY original_id`, db).rows.map((r) => r[0]!);
/** The hash a correct build stores for this entry on top of `prevHex`, at `alg` (2 from POLY-223's cut-over on; 1 for rows written before it). */
export function expectedHash(db: string, entryId: string, prevHex: string, alg: 1 | 2 = 2): string {
  const { entry, lines } = storedEntry(db, entryId);
  return link(Buffer.from(prevHex, 'hex'), entry, lines, String(alg), alg === 2 ? originalsOf(db, entryId) : []).toString('hex');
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

/** The whole chain a correct build holds for these entry ids, in this order from the seed; every row at `alg` (one number, or one per row). */
export function expectedChain(db: string, entity: string, entryIds: string[], alg: 1 | 2 | (1 | 2)[] = 2): ChainRow[] {
  let prev = seedHex(entity);
  return entryIds.map((entryId, i) => {
    const v = Array.isArray(alg) ? alg[i]! : alg;
    const entryHash = expectedHash(db, entryId, prev, v);
    const row = { number: i + 1, entryId, prevHash: prev, entryHash, algVersion: v };
    prev = entryHash;
    return row;
  });
}

// ------------------------------------------------------------------ golden vectors as rows (POLY-223 ruling §9: the split of ledger-chain-text)
export type Vector = { name: string; entry: Row; lines: Row[]; prev_hash: string; canonical: string; entry_hash: string; db?: Row; originals?: string[] };
/** A SQL string literal carrying exactly these code points, written as ASCII escapes so no transport can change them. */
export const lit = (v: string | null | undefined): string => {
  if (v === null || v === undefined) return 'NULL';
  let out = '';
  for (const c of v) {
    const n = c.codePointAt(0)!;
    out += n >= 32 && n < 127 && c !== '\\' && c !== "'" ? c : `\\+${n.toString(16).padStart(6, '0')}`;
  }
  return `U&'${out}'`;
};
/**
 * A throwaway clone opened for vector rows: no stamp, no write-time normalisation, no bidi CHECK, no marker CHECK, counter triggers off, and
 * the link table's user triggers off (its rows name originals the vectors do not hold). The chain writer and its version guard stay on.
 */
export function openForVectors(db: string): void {
  must(`ALTER TABLE public.journal_line DROP CONSTRAINT journal_line_memo_text_check;
    ALTER TABLE public.journal_entry DROP CONSTRAINT IF EXISTS journal_entry_marked;
    ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_10_stamp;
    -- the vectors' entries are synthetic: no draft, no feed, no raw row, so the import and manual checks are off on this clone
    ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_40_import, DISABLE TRIGGER journal_entry_41_import_repoint, DISABLE TRIGGER journal_entry_45_manual,
      DISABLE TRIGGER journal_entry_47_import_opening, DISABLE TRIGGER journal_entry_48_import_feed, DISABLE TRIGGER journal_entry_49_reversed_drafts;
    ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_10_open_entry, DISABLE TRIGGER journal_line_15_chain_guard;
    ALTER TABLE public.entity_journal_counter DISABLE TRIGGER USER;
    ALTER TABLE public.journal_entry_original DISABLE TRIGGER USER;`, db);
}
const made = new Map<string, Set<string>>();
/**
 * One vector's entry, lines and link rows in one replica-mode transaction. `chain: 'writer'` leaves app.chain_entry() to chain it at commit;
 * `chain: 'planted'` writes the vector's own chain row at version 1 with the writer and the version guard off inside the transaction, and
 * moves the counter's head to it (a v1 row as an instance before the cut-over holds it).
 */
export function plantVector(db: string, v: Vector, chain: 'writer' | 'planted'): void {
  const e = v.entry;
  const entity = e.entity_id!;
  const seen = made.get(db) ?? new Set<string>();
  made.set(db, seen);
  const make = seen.has(entity) ? '' : `INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id, chart_template) -- POLY-209: bare keeps this fixture's chart as before 0060
    VALUES ('${entity}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'vector ${seen.size}', 'business_c_corp', '${ID.owner}', 'bare');`;
  seen.add(entity);
  const off = chain === 'planted' ? `ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_50_chain; ALTER TABLE public.journal_chain DISABLE TRIGGER journal_chain_10_version;` : '';
  const on = chain === 'planted' ? `ALTER TABLE public.journal_entry ENABLE ALWAYS TRIGGER journal_entry_50_chain; ALTER TABLE public.journal_chain ENABLE ALWAYS TRIGGER journal_chain_10_version;` : '';
  const planted = chain === 'planted' ? `INSERT INTO public.journal_chain (entity_id, journal_number, entry_id, prev_hash, entry_hash, alg_version)
      VALUES ('${entity}', ${e.journal_number}, ${lit(e.id)}, decode('${v.prev_hash}', 'hex'), decode('${v.entry_hash}', 'hex'), 1);
    UPDATE public.entity_journal_counter SET head_number = ${e.journal_number}, head_hash = decode('${v.entry_hash}', 'hex') WHERE entity_id = '${entity}';` : '';
  const links = (v.originals ?? []).map((o) => `INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id) VALUES ('${entity}', ${lit(e.id)}, ${lit(o)});`).join('\n');
  // the chain writer and the version guard go off before the transaction and on after it: ALTER TABLE refuses a table with pending trigger events
  must(`${off}
    BEGIN; SET LOCAL session_replication_role = replica;
    ${make}
    UPDATE public.entity_journal_counter SET last_number = ${e.journal_number} WHERE entity_id = '${entity}';
    INSERT INTO public.journal_entry (id, entity_id, journal_number, posting_date, description, actor_kind, actor_id, reverses_entry_id, replaces_entry_id, source_ref, created_at, created_txid)
      VALUES (${lit(e.id)}, ${lit(entity)}, ${e.journal_number}, ${lit(v.db?.posting_date ?? e.posting_date)}, ${lit(e.description)}, ${lit(e.actor_kind)}, ${lit(e.actor_id)},
        ${lit(e.reverses_entry_id)}, ${lit(e.replaces_entry_id)}, ${lit(e.source_ref)}, ${lit(v.db?.created_at ?? e.created_at)}, pg_current_xact_id());
    INSERT INTO public.journal_line (id, entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo) VALUES
      ${v.lines.map((l) => `(${lit(l.id)}, ${lit(l.entry_id)}, ${lit(l.entity_id)}, ${l.line_no}, ${lit(l.account_id)}, ${lit(l.currency)}, ${l.native_amount}, ${l.base_amount}, ${l.fx_rate ?? 'NULL'}, ${lit(l.memo)})`).join(',\n      ')};
    ${links}
    ${planted}
    COMMIT;
    ${on}`, db);
}
/** verify-v1.sql (or any verifier file) run on its own, prepared from the checkout as the drill prepares it: [verdict, journal number, entries]. */
export function verifyWithFile(db: string, file: string, entity: string): string[] {
  const sql = readFileSync(join(CHAIN_DIR, file), 'utf8');
  // The file returns (entity_id, verdict, journal_number, entries); the first column is dropped so a row reads as app.verify_chain's does.
  const r = must(`PREPARE qa_verify(uuid) AS ${sql};
    EXECUTE qa_verify('${entity}');`, db).rows[0];
  if (!r) throw new Error(`${file}: no row for ${entity}`);
  return [r[1]!, r[2] ?? '', r[3]!];
}

/**
 * Rewrite the entity's chain so rows 1..k are version 1 (as an instance from before POLY-223's cut-over holds them) and the rest keep their stored
 * version, every hash recomputed for its version and place and the head moved with it: a clean mixed chain, built behind every guard.
 */
export function asMixedChain(db: string, entity: string, k: number): void {
  const rows = chainOf(db, entity);
  let prev = seed(entity);
  const sets = rows.map((r) => {
    const alg = r.number <= k ? 1 : r.algVersion;
    const { entry, lines } = storedEntry(db, r.entryId);
    const h = link(prev, entry, lines, String(alg), alg === 2 ? originalsOf(db, r.entryId) : []);
    const s = `UPDATE public.journal_chain SET alg_version = ${alg}, prev_hash = decode('${prev.toString('hex')}', 'hex'), entry_hash = decode('${h.toString('hex')}', 'hex') WHERE entry_id = '${r.entryId}'`;
    prev = h;
    return s;
  });
  tamper(db, `${sets.join(';\n')};
    UPDATE public.entity_journal_counter SET head_hash = decode('${prev.toString('hex')}', 'hex') WHERE entity_id = '${entity}'`);
  const got = chainOf(db, entity).map((r) => r.algVersion);
  if (got.slice(0, k).some((a) => a !== 1)) throw new Error(`asMixedChain: rows 1..${k} not version 1: ${got.join(',')}`);
}
