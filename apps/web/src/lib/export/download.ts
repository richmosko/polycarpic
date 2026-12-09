// POLY-110 R6, R8: the export is a fetch whose body is read as a stream. The first line is the header (time, head, rows); every later line that
// starts `{"t":` is a record, counted against the header's `rows`. The file response has no Content-Length (RV2), so the stream ends cleanly only after
// the server's COMMIT; an errored or cancelled stream is a dropped download. The page hashes nothing (RV7).
import { HEADER_CAP, type ExportHeader } from './header';

export type ExportFailure = 'step_up_required' | 'not_found' | 'too_many' | 'too_big' | 'failed' | 'dropped';

export class ExportError extends Error {
  constructor(
    readonly kind: ExportFailure,
    /** The server's request id, when the response carried one: the operator's reference on #failed. */
    readonly reference: string | null = null,
  ) {
    super(kind);
  }
}

const FILE_NAME = /filename="?(polycarpic-[0-9a-f-]{36}-[0-9]{8}T[0-9]{6}Z\.jsonl)"?/;
const ROW = [0x7b, 0x22, 0x74, 0x22, 0x3a]; // {"t":

/** Counts record lines across chunk boundaries, and collects the first line (the header) up to the cap. */
export class LineReader {
  rows = 0;
  header: ExportHeader | null = null;
  #line = 0;
  #prefix: number[] = [];
  #first: number[] = [];
  #broken = false;

  /** Feeds one chunk; returns true when the header line has just been completed. */
  feed(chunk: Uint8Array): boolean {
    let completed = false;
    let at = 0;
    while (at < chunk.length) {
      const lf = chunk.indexOf(10, at);
      const end = lf < 0 ? chunk.length : lf;
      this.#take(chunk, at, end);
      if (lf < 0) break;
      if (this.#line === 0) completed = this.#finishHeader() || completed;
      else if (this.#prefix.length === ROW.length && ROW.every((b, i) => this.#prefix[i] === b)) this.rows += 1;
      this.#line += 1;
      this.#prefix = [];
      at = lf + 1;
    }
    return completed;
  }

  #take(chunk: Uint8Array, from: number, to: number) {
    if (this.#line === 0) {
      if (this.#first.length + (to - from) > HEADER_CAP) {
        this.#broken = true;
        return;
      }
      for (let i = from; i < to; i++) this.#first.push(chunk[i]!);
    }
    for (let i = from; i < to && this.#prefix.length < ROW.length; i++) this.#prefix.push(chunk[i]!);
  }

  #finishHeader(): boolean {
    if (this.#broken) throw new ExportError('failed');
    try {
      const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(this.#first)));
      const h = parsed as ExportHeader;
      if (typeof parsed !== 'object' || parsed === null || typeof h.rows !== 'number' || typeof h.exported_at !== 'string') throw new Error('shape');
      this.header = h;
      return true;
    } catch {
      throw new ExportError('failed');
    }
  }
}

/** R2's name, rebuilt from the header when the response carries none: `polycarpic-<entity uuid>-<YYYYMMDDTHHMMSSZ>.jsonl`. */
export const fileNameFor = (h: ExportHeader): string => `polycarpic-${h.entity.id}-${h.exported_at.replace(/[-:]/g, '').replace(/\.\d+/, '').replace(/Z?$/, 'Z')}.jsonl`;

const refusal =async (res: Response): Promise<ExportError> => {
  const reference = res.headers.get('x-request-id');
  const code = ((await res.json().catch(() => ({}))) as { code?: string }).code;
  if (res.status === 403 && code === 'step_up_required') return new ExportError('step_up_required');
  if (res.status === 404) return new ExportError('not_found');
  if (res.status === 422 && code === 'export_too_large') return new ExportError('too_big');
  if (res.status === 429) return new ExportError('too_many');
  return new ExportError('failed', reference);
};

export type Download = { blob: Blob; header: ExportHeader; fileName: string; bytes: number };

/**
 * POSTs the export and reads the stream to its clean end. `onHeader` fires once with the header line, `onRows` after each chunk with the record
 * count so far. Resolves only on a clean end; every other way out throws an ExportError (a cancel, a reset or a stream error after the first byte is
 * `dropped`; the same before any byte is `failed`).
 */
export async function downloadExport(
  entityId: string,
  o: { signal: AbortSignal; onHeader: (h: ExportHeader) => void; onRows: (n: number) => void; fetchFn?: typeof fetch },
): Promise<Download> {
  const doFetch = o.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`/api/v1/entities/${encodeURIComponent(entityId)}/export`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}', signal: o.signal });
  } catch {
    throw new ExportError(o.signal.aborted ? 'dropped' : 'failed');
  }
  if (!res.ok) throw await refusal(res);
  if (!res.body) throw new ExportError('failed', res.headers.get('x-request-id'));
  const reference = res.headers.get('x-request-id');
  const reader = res.body.getReader();
  const lines = new LineReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      bytes += value.length;
      if (lines.feed(value)) o.onHeader(lines.header!);
      o.onRows(lines.rows);
    }
  } catch (e) {
    if (e instanceof ExportError) throw new ExportError(e.kind, reference);
    throw new ExportError(parts.length === 0 ? (o.signal.aborted ? 'dropped' : 'failed') : 'dropped', reference);
  }
  if (!lines.header) throw new ExportError('failed', reference);
  const fileName = FILE_NAME.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fileNameFor(lines.header);
  const blob = new Blob(parts as BlobPart[], { type: 'application/x-ndjson' });
  return { blob, header: lines.header, fileName, bytes };
}

/** Hands the Blob to the browser as a download. The object URL is revoked at once after the click. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
