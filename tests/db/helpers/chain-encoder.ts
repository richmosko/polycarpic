// POLY-109: the test-only reference encoder of the canonical encoding, alg_version 1 (and 2 since POLY-223). Written from architect-ruling.md §3 (frozen at
// ce0af678), never from the SQL; the golden vectors and every database hash assertion are judged against it. Nothing outside tests imports it.
// The column order comes from packages/ledger/chain/fields-v1.json (R3), read on first use.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHAIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'packages', 'ledger', 'chain');

/** One row as text: every value in its canonical text form (§3.1 "Text forms"), NULL as null. */
export type Row = Record<string, string | null>;
export type Fields = Record<'journal_entry' | 'journal_line', { encoded: string[]; excluded: Record<string, string> }>;

let cached: Fields | null = null;
export const fields = (): Fields => (cached ??= JSON.parse(readFileSync(join(CHAIN_DIR, 'fields-v1.json'), 'utf8')) as Fields);

export const sha256 = (...parts: Buffer[]): Buffer => createHash('sha256').update(Buffer.concat(parts)).digest();

/** int4send(octet_length(b)) ‖ b; NULL is the four bytes ff ff ff ff and nothing else. */
export function field(v: string | null): Buffer {
  const len = Buffer.alloc(4);
  if (v === null) { len.writeInt32BE(-1); return len; }
  const b = Buffer.from(v, 'utf8');
  len.writeInt32BE(b.length);
  return Buffer.concat([len, b]);
}

/**
 * E1 alg_version, E2–E12 the entry, E13 the line count, then L1–L10 for each line in line_no order. Version 2 (POLY-223 ruling §2.5, A1.1) adds,
 * after E13, E14 the originals count and E15… each original id, the lowercase text sorted by code unit. Version 1 takes no originals.
 */
export function canonical(entry: Row, lines: Row[], algVersion = '1', originals: readonly string[] = []): Buffer {
  const f = fields();
  const take = (row: Row, name: string) => {
    if (!(name in row)) throw new Error(`reference encoder: the row has no ${name}`);
    return field(row[name]!);
  };
  if (algVersion !== '1' && algVersion !== '2') throw new Error(`reference encoder: no alg_version ${algVersion}`);
  if (algVersion === '1' && originals.length > 0) throw new Error('reference encoder: version 1 encodes no originals');
  const ordered = [...lines].sort((a, b) => Number(a.line_no) - Number(b.line_no));
  const sorted = originals.map((o) => o.toLowerCase()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return Buffer.concat([
    field(algVersion),
    ...f.journal_entry.encoded.map((n) => take(entry, n)),
    field(String(ordered.length)),
    ...(algVersion === '2' ? [field(String(sorted.length)), ...sorted.map((o) => field(o))] : []),
    ...ordered.flatMap((l) => f.journal_line.encoded.map((n) => take(l, n))),
  ]);
}

/** sha256('polycarpic.ledger.chain.seed.v1' ‖ the entity id's 16 bytes) (§3.1 Seed). */
export const seed = (entityId: string): Buffer =>
  sha256(Buffer.from('polycarpic.ledger.chain.seed.v1', 'utf8'), Buffer.from(entityId.replaceAll('-', ''), 'hex'));

/** entry_hash = sha256(prev_hash as 32 raw bytes ‖ canonical(entry)) (§3.1 Link); the version and originals as canonical takes them. */
export const link = (prev: Buffer, entry: Row, lines: Row[], algVersion = '1', originals: readonly string[] = []): Buffer =>
  sha256(prev, canonical(entry, lines, algVersion, originals));

const p2 = (n: number) => String(n).padStart(2, '0');
/** A date as days from 1970-01-01, to its text form: the year unpadded, then -MM-DD. AD years only (vectors carry any other form as text). */
export function dateText(days: number): string {
  const d = new Date(days * 86_400_000);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}
/** A timestamptz as microseconds from the Unix epoch, to its UTC text form with six fraction digits and Z. */
export function timestampText(micros: bigint): string {
  let frac = micros % 1_000_000n;
  let secs = micros / 1_000_000n;
  if (frac < 0n) { frac += 1_000_000n; secs -= 1n; }
  const d = new Date(Number(secs) * 1000);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}.${String(frac).padStart(6, '0')}Z`;
}
