// The export (POLY-110 ruling R2, R6, R7, R8): build the whole file in memory inside one REPEATABLE READ transaction, then hand it to the route to
// stream. Nothing touches disk. Every read runs as the caller (poly_app, row-level security in force) with `WHERE entity_id = $id` (S6); the
// only writes are the database's: app.begin_export before the first read and app.complete_export after the last byte has gone out.
import { createHash } from 'node:crypto';
import { sql, type Tx } from '@poly/db';
import fields from '../chain/fields-v1.json' with { type: 'json' };
import { exportTables, type ExportTable } from './export-tables.ts';
import type { ChainHead } from './chain.ts';
import { head } from './chain.ts';
import type { ExportCard, ExportCounts, ExportHeader, ExportPageData, LastExport, RecheckResult } from './export-types.ts';

/** The refusals the route maps to a status: not_found 404, step_up_required 403, too_many 429, export_too_large 422. */
export type ExportRefusalCode = 'not_found' | 'step_up_required' | 'too_many' | 'export_too_large';
export class ExportRefused extends Error {
  code: ExportRefusalCode;
  constructor(code: ExportRefusalCode) {
    super(code);
    this.name = 'ExportRefused';
    this.code = code;
  }
}
/** The wall-clock cap (C3.1) ran out before the file was built. The route answers 500 `#failed`; the transaction rolls back. */
export class ExportDeadline extends Error {
  constructor() {
    super('export deadline');
    this.name = 'ExportDeadline';
  }
}

export const HEADER_MAX_BYTES = 4096;
export const CHUNK_BYTES = 64 * 1024;
const ENTITY_NAME_MAX = 128;
const FETCH_ROWS = 500;

type PgError = { code?: unknown; message?: unknown; cause?: unknown };
function pgError(err: unknown): { code: string; message: string } | null {
  for (let e = err as PgError | undefined, i = 0; e && typeof e === 'object' && i < 5; e = e.cause as PgError | undefined, i++) {
    if (typeof e.code === 'string' && typeof e.message === 'string') return { code: e.code, message: e.message };
  }
  return null;
}
/** The database's own refusals of begin_export and recheck_export; anything else is the caller's failure. */
export function refusal(err: unknown): ExportRefused | null {
  const e = pgError(err);
  if (!e) return null;
  if (e.code === 'P0001' && e.message === 'not_found') return new ExportRefused('not_found');
  if (e.code === '42501' && e.message === 'step_up_required') return new ExportRefused('step_up_required');
  // POLY-190: too_many is begin_export's own refusal alone (another export of the entity holds its lock). Any other 55P03 is a lock wait past
  // the role's lock_timeout in begin_export, a read or recheck_export; it is rethrown and ends as the deadline does (rolled back, 500).
  if (e.code === '55P03' && e.message === 'export_in_progress') return new ExportRefused('too_many');
  return null;
}

export interface BuildOptions {
  /** The buffer cap in bytes (C3.2, R6). */
  maxBytes: number;
  /** The wall-clock deadline, epoch milliseconds (C3.1). */
  deadline: number;
}
export interface BuiltExport {
  fileName: string;
  header: ExportHeader;
  /** The header line first, then the body in chunks of about 64 KiB. */
  parts: Buffer[];
  bytes: number;
  /** SHA-256 over every byte, 64 lowercase hex. Never inside the file. */
  sha256: string;
  rows: number;
  /** Drops the buffer (C3.4). Called on every exit path. */
  dispose(): void;
}

/** The text of a chained column in ENCODING.md's form, as verify-v1.sql writes it; null when the column is not one of the two special forms. */
function chainedExpr(table: string, column: string, ref: ReturnType<typeof sql.identifier>): ReturnType<typeof sql> | null {
  if (table === 'public.journal_entry' && column === 'posting_date') {
    return sql`CASE WHEN pg_catalog.isfinite(${ref}) THEN (EXTRACT(YEAR FROM ${ref}))::int::text || pg_catalog.to_char(${ref}::timestamp, '-MM-DD') ELSE ${ref}::text END`;
  }
  if (table === 'public.journal_entry' && column === 'created_at') {
    return sql`CASE WHEN pg_catalog.isfinite(${ref}) THEN (EXTRACT(YEAR FROM (${ref} AT TIME ZONE 'UTC')))::int::text || pg_catalog.to_char(${ref} AT TIME ZONE 'UTC', '-MM-DD"T"HH24:MI:SS.US"Z"') ELSE ${ref}::text END`;
  }
  return null;
}

/** The table's columns in emit order: a chained table lists its encoded fields in fields-v1.json order first. */
function emitColumns(t: ExportTable): string[] {
  const chained = t.name === 'public.journal_entry' ? fields.journal_entry.encoded : t.name === 'public.journal_line' ? fields.journal_line.encoded : null;
  if (!chained) return t.columns;
  return [...chained.filter((c) => t.columns.includes(c)), ...t.columns.filter((c) => !chained.includes(c))];
}

function orderBy(t: ExportTable): ReturnType<typeof sql> {
  if (t.name === 'public.journal_entry') return sql`t.journal_number, t.id`;
  if (t.name === 'public.journal_line') return sql`(SELECT e.journal_number FROM public.journal_entry e WHERE e.id = t.entry_id), t.line_no, t.id`;
  // POLY-223 §6, A1.1: by the combined entry's journal number, then the original's id as a uuid (byte order), never text under a collation.
  if (t.name === 'public.journal_entry_original') return sql`(SELECT e.journal_number FROM public.journal_entry e WHERE e.entity_id = t.entity_id AND e.id = t.entry_id), t.original_id`;
  const key = t.key.length ? t.key : t.columns.slice(0, 1);
  return sql.join(key.map((k) => sql`t.${sql.identifier(k)}`), sql`, `);
}

function selectOf(t: ExportTable, columns: string[], entityId: string): ReturnType<typeof sql> {
  const list = sql.join(
    columns.map((c) => {
      const ref = sql`t.${sql.identifier(c)}`;
      const ident = sql.identifier(c);
      if (t.name === 'public.raw_transaction_payload' && c === 'payload') return sql`${ref} AS ${ident}`;
      return sql`${chainedExpr(t.name, c, ref as unknown as ReturnType<typeof sql.identifier>) ?? sql`${ref}::text`} AS ${ident}`;
    }),
    sql`, `,
  );
  return sql`SELECT ${list} FROM ${sql.identifier(t.schema)}.${sql.identifier(t.table)} t WHERE t.entity_id = ${entityId}::uuid ORDER BY ${orderBy(t)}`;
}

const capName = (name: string): string => {
  const points = [...name];
  return points.length > ENTITY_NAME_MAX ? points.slice(0, ENTITY_NAME_MAX).join('') + '…' : name;
};

/** `polycarpic-<entity uuid>-<YYYYMMDDTHHMMSSZ>.jsonl` from the transaction's instant in its one text form (Addendum 1, item 9). */
export const exportFileName = (entityId: string, at: string): string => `polycarpic-${entityId.toLowerCase()}-${at.slice(0, 19).replace(/[-:]/g, '')}Z.jsonl`;

/** Sets the statement timeout to the time that remains (at least 1 s), before each statement (C3.1). */
async function timeLeft(tx: Tx, deadline: number): Promise<void> {
  const left = deadline - Date.now();
  if (left <= 0) throw new ExportDeadline();
  await tx.execute(sql`SELECT pg_catalog.set_config('statement_timeout', ${Math.max(1000, left)}::text || 'ms', true)`);
}

/**
 * Begins the export (the database checks the lock, the step-up, the role, the snapshot and the single run), reads every exported table and
 * returns the built file. The transaction must be `withSession(…, { isolation: 'repeatable read' })`. Over the cap: ExportRefused
 * `export_too_large`, with nothing sent. The caller disposes the result on every exit path.
 */
export async function buildExport(tx: Tx, entityId: string, opts: BuildOptions): Promise<BuiltExport> {
  await timeLeft(tx, opts.deadline);
  await tx.execute(sql`SELECT pg_catalog.set_config('TimeZone', 'UTC', true), pg_catalog.set_config('DateStyle', 'ISO, YMD', true),
    pg_catalog.set_config('IntervalStyle', 'postgres', true), pg_catalog.set_config('bytea_output', 'hex', true)`);

  let begun: { marker: string; journal_number: string | null; entry_hash: string | null; alg_version: number | null; exported_at: string } | undefined;
  try {
    begun = (await tx.execute<NonNullable<typeof begun>>(sql`SELECT * FROM app.begin_export(${entityId}::uuid)`)).rows[0];
  } catch (e) {
    throw refusal(e) ?? e;
  }
  if (!begun) throw new ExportRefused('not_found');

  await timeLeft(tx, opts.deadline);
  const meta = (await tx.execute<{ id: string; name: string | null; type: string }>(sql`
    SELECT e.id::text AS id, e.name, coalesce(y.system_key, y.name) AS type
      FROM public.entity e JOIN public.entity_type y ON y.id = e.type_id
     WHERE e.id = ${entityId}::uuid`)).rows[0];
  if (!meta) throw new ExportRefused('not_found');

  const tables = await exportTables(tx);
  const chunks: Buffer[] = [];
  let bytes = 0;
  let pending: string[] = [];
  let pendingBytes = 0;
  const flush = () => {
    if (!pendingBytes) return;
    const buf = Buffer.from(pending.join(''), 'utf8');
    chunks.push(buf);
    pending = [];
    pendingBytes = 0;
    bytes += buf.length;
    if (bytes > opts.maxBytes) throw new ExportRefused('export_too_large');
  };
  const emit = (line: string) => {
    pending.push(line);
    pendingBytes += line.length;
    if (pendingBytes >= CHUNK_BYTES) flush();
  };

  const counts: Record<string, number> = {};
  let rows = 0;
  try {
    for (const t of tables) {
      const columns = emitColumns(t);
      emit(JSON.stringify({ table: t.name, columns }) + '\n');
      counts[t.name] = 0;
      await timeLeft(tx, opts.deadline);
      await tx.execute(sql`DECLARE export_cur NO SCROLL CURSOR FOR ${selectOf(t, columns, entityId)}`);
      for (;;) {
        await timeLeft(tx, opts.deadline);
        const got = (await tx.execute<Record<string, unknown>>(sql`FETCH FORWARD ${sql.raw(String(FETCH_ROWS))} FROM export_cur`)).rows;
        for (const r of got) emit(JSON.stringify({ t: t.name, r: columns.map((c) => r[c] ?? null) }) + '\n');
        counts[t.name] += got.length;
        rows += got.length;
        if (got.length < FETCH_ROWS) break;
      }
      await tx.execute(sql`CLOSE export_cur`);
    }
    flush();
  } catch (e) {
    chunks.length = 0;
    throw e;
  }

  const headValue = begun.journal_number === null ? null : { journal_number: begun.journal_number, entry_hash: begun.entry_hash!, alg_version: Number(begun.alg_version) };
  const header: ExportHeader = {
    format: 'polycarpic.export',
    format_version: 1,
    entity: { id: meta.id, type: meta.type, name: capName(meta.name ?? '') },
    exported_at: begun.exported_at,
    marker: begun.marker,
    head: headValue,
    head_reason: headValue ? null : 'no_posted_entries',
    tables: tables.map((t) => t.name),
    counts,
    rows,
  };
  const headerBytes = Buffer.from(JSON.stringify(header) + '\n', 'utf8');
  if (headerBytes.length > HEADER_MAX_BYTES) throw new Error('export header over 4 KiB');
  bytes += headerBytes.length;
  if (bytes > opts.maxBytes) {
    chunks.length = 0;
    throw new ExportRefused('export_too_large');
  }
  const hash = createHash('sha256').update(headerBytes);
  for (const c of chunks) hash.update(c);
  const parts = [headerBytes, ...chunks];
  return {
    fileName: exportFileName(meta.id, begun.exported_at),
    header,
    parts,
    bytes,
    sha256: hash.digest('hex'),
    rows,
    dispose() {
      parts.length = 0;
      chunks.length = 0;
    },
  };
}

/** Writes the receipt: the `export.completed` event and one mail row per owner. Called once, after the last byte has been pulled (R6 step 5). */
export async function completeExport(tx: Tx, entityId: string, built: Pick<BuiltExport, 'sha256' | 'bytes'>): Promise<string> {
  const r = await tx.execute<{ id: string }>(sql`SELECT app.complete_export(${entityId}::uuid, ${built.sha256}, ${built.bytes}::bigint) AS id`);
  return r.rows[0]!.id;
}

/** The latest visible receipt (R8, S18); the file name is rebuilt from the entity id and the event's time. */
export async function lastExport(tx: Tx, entityId: string): Promise<LastExport | null> {
  const r = (await tx.execute<{ at: string; actor: string; payload: { sha256: string; bytes: number | string; head: { journal_number: string; entry_hash: string; alg_version: number } | null } }>(sql`
    SELECT pg_catalog.to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at, a.actor_user_id::text AS actor, a.payload
      FROM public.audit_event a
     WHERE a.entity_id = ${entityId}::uuid AND a.kind = 'export.completed'
     ORDER BY a.created_at DESC, a.id DESC LIMIT 1`)).rows[0];
  if (!r) return null;
  const h = r.payload.head;
  return {
    at: r.at,
    actorUserId: r.actor,
    fileName: exportFileName(entityId, r.at),
    sha256: r.payload.sha256,
    bytes: Number(r.payload.bytes),
    head: h ? { journalNumber: h.journal_number, entryHash: h.entry_hash, algVersion: h.alg_version } : null,
  };
}

/** Every exported table's current row count for the entity, under the caller's row-level security (R8). */
export async function exportCounts(tx: Tx, entityId: string): Promise<ExportCounts> {
  const byTable: Record<string, number> = {};
  for (const t of await exportTables(tx)) {
    const r = await tx.execute<{ n: string }>(sql`SELECT pg_catalog.count(*)::text AS n FROM ${sql.identifier(t.schema)}.${sql.identifier(t.table)} WHERE entity_id = ${entityId}::uuid`);
    byTable[t.name] = Number(r.rows[0]!.n);
  }
  return { byTable, total: Object.values(byTable).reduce((x, y) => x + y, 0) };
}

/** The page's four named counts and the total over the derived list (R8). */
export async function exportCard(tx: Tx, entityId: string): Promise<ExportCard> {
  const { byTable, total } = await exportCounts(tx, entityId);
  return {
    accounts: byTable['public.ledger_account'] ?? 0,
    journalEntries: byTable['public.journal_entry'] ?? 0,
    rawImports: byTable['public.raw_transaction'] ?? 0,
    drafts: byTable['public.draft'] ?? 0,
    total,
  };
}

/** Everything the export page loads: the card, the receipt, the current head and the entries since the receipt's head. */
export async function exportPage(tx: Tx, entityId: string): Promise<ExportPageData> {
  const card = await exportCard(tx, entityId);
  const last = await lastExport(tx, entityId);
  const now: ChainHead | null = await head(tx, entityId);
  let entriesSince: number | null = null;
  if (last) entriesSince = now === null ? 0 : Number(BigInt(now.journalNumber) - (last.head ? BigInt(last.head.journalNumber) : 0n));
  return { card, lastExport: last, head: now, entriesSince };
}

/** The re-check (R7): the header's entity must be the route's, before the database is asked; the answer holds nothing from the file. */
export async function recheckExport(tx: Tx, entityId: string, header: { entity: { id: string }; head: { journal_number: string; entry_hash: string } | null }): Promise<RecheckResult> {
  if (header.entity.id.toLowerCase() !== entityId.toLowerCase()) return { result: 'not_this_entity', journal_number: null, code: null };
  await tx.execute(sql`SELECT pg_catalog.set_config('statement_timeout', '60s', true)`);
  const number = header.head?.journal_number ?? null;
  const hash = header.head?.entry_hash ?? null;
  try {
    const r = (await tx.execute<{ result: string; journal_number: string | null; code: string | null }>(
      sql`SELECT * FROM app.recheck_export(${entityId}::uuid, ${number}::bigint, ${hash}::text)`,
    )).rows[0];
    if (!r) throw new ExportRefused('not_found');
    return { result: r.result, journal_number: r.journal_number, code: r.code } as RecheckResult;
  } catch (e) {
    throw refusal(e) ?? e;
  }
}
