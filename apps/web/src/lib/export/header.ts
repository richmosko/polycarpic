// POLY-110 R7: the re-check reads the chosen file's first line only (File.slice, at most 4 KiB, up to the first LF) and posts that object alone.
// No other byte of the file is read, and nothing here hashes the file (R1, RV7).
export const HEADER_CAP = 4096;

export type ExportHead = { journal_number: string; entry_hash: string; alg_version: number };
export type ExportHeader = {
  format: string;
  format_version: number;
  entity: { id: string; type?: string; name?: string };
  exported_at: string;
  marker?: string;
  head: ExportHead | null;
  head_reason?: string | null;
  tables?: string[];
  counts?: Record<string, number | string>;
  rows: number;
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The bytes up to the first LF within the cap, decoded as UTF-8 and parsed. Null: no LF in the first 4 KiB, not UTF-8, or not a JSON object. */
export async function readHeaderObject(file: Blob): Promise<Record<string, unknown> | null> {
  const bytes = new Uint8Array(await file.slice(0, HEADER_CAP).arrayBuffer());
  const lf = bytes.indexOf(10);
  if (lf < 0) return null;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, lf)));
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The file's head as the page words it: a well-formed head, null for none, undefined when the object has no usable head field. */
export function headOf(h: Record<string, unknown>): ExportHead | null | undefined {
  if (!('head' in h)) return undefined;
  if (h.head === null) return null;
  const head = h.head;
  if (!isObject(head)) return undefined;
  const { journal_number: n, entry_hash: hash, alg_version: alg } = head;
  if (typeof n !== 'string' || !/^[1-9][0-9]*$/.test(n) || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash) || typeof alg !== 'number') return undefined;
  return { journal_number: n, entry_hash: hash, alg_version: alg };
}

export function entityIdOf(h: Record<string, unknown>): string | null {
  return isObject(h.entity) && typeof h.entity.id === 'string' ? h.entity.id : null;
}
