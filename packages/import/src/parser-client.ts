// The worker's side of the parser sandbox (POLY-196 ruling §5, Addendum 3). One request per connection: a header frame and a body frame
// out; a head, one frame per row, and an end back. The deadline runs from connect to the answer's last byte (never an idle timer). Nothing here reads a row: the writer does.
import { randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { connect } from 'node:net';
import { byteReader, decodeJson, encodeFrame, encodeJson, FrameInvalid, PARSER_ANSWER_MAX_BYTES, PARSER_INPUT_MAX_BYTES, PARSER_REFUSALS, PARSER_ROW_MAX_BYTES, PARSER_ROWS_MAX, type ParseHeader, type ParserRefusal } from '@poly/parse';
import type { FetchedInput } from './adapter.ts';
import { ImportFailure, type ImportFailureCode } from './failure.ts';

export interface ParserTransport {
  /**
   * The answer's frames, one at a time, as they arrive (Addendum 3). Ends when the socket closes. Throws ImportFailure: parser_unavailable
   * (no socket), parser_timeout (the deadline, from connect to the last byte), answer_too_large (a frame over PARSER_ROW_MAX_BYTES, or the
   * running total over the answer cap). A close or a reset in the middle of a frame ends the frames; the caller sees no `end`.
   */
  exchange(header: ParseHeader, body: Uint8Array, deadlineMs: number): AsyncGenerator<Uint8Array, void, number | undefined>;
}

const UNAVAILABLE = new Set(['ENOENT', 'ECONNREFUSED', 'EACCES', 'ENOTSOCK', 'EAGAIN']);

/** The transport over the sandbox's unix socket. `maxAnswer` is for tests; the worker uses the default. */
export function socketTransport(path: string, maxAnswer: number = PARSER_ANSWER_MAX_BYTES): ParserTransport {
  return {
    async *exchange(header, body, deadlineMs): AsyncGenerator<Uint8Array, void, number | undefined> {
      // SC6: the parser owns the directory, so the path must be a socket, never a symlink to somewhere else.
      const st = await lstat(path).catch(() => null);
      if (!st?.isSocket()) throw new ImportFailure('parser_unavailable');
      const sock = connect(path);
      let timedOut = false;
      let got = 0;
      const timer = setTimeout(() => {
        timedOut = true;
        sock.destroy();
      }, deadlineMs);
      sock.on('connect', () => {
        sock.write(encodeFrame(encodeJson(header)));
        sock.write(encodeFrame(body));
      });
      const counted = async function* (): AsyncGenerator<Uint8Array> {
        for await (const c of sock as AsyncIterable<Buffer>) {
          got += c.length;
          yield c;
        }
      };
      const reader = byteReader(counted());
      let total = 0;
      // The caller may lower the next frame's cap (`next(max)`): after the 20,000th row only an end frame fits (SC7).
      let cap = PARSER_ROW_MAX_BYTES;
      try {
        for (;;) {
          let frame: Uint8Array;
          try {
            // SC7: every cap is checked from the length prefix, before a byte of the frame's body is read; never left to the server.
            const p = await reader.read(4);
            const len = new DataView(p.buffer, p.byteOffset, 4).getUint32(0, false);
            if (len > cap) throw cap < PARSER_ROW_MAX_BYTES ? new ImportFailure('too_many_rows') : new ImportFailure('answer_too_large');
            total += 4 + len;
            if (total > maxAnswer) throw new ImportFailure('answer_too_large');
            frame = await reader.read(len);
          } catch (e) {
            if (timedOut) throw new ImportFailure('parser_timeout');
            if (e instanceof ImportFailure) throw e;
            const code = (e as NodeJS.ErrnoException).code;
            if (got === 0 && code !== undefined && UNAVAILABLE.has(code)) throw new ImportFailure('parser_unavailable');
            // The socket ended or was reset: the frames end here.
            return;
          }
          const next: unknown = yield frame;
          cap = typeof next === 'number' ? next : PARSER_ROW_MAX_BYTES;
        }
      } finally {
        clearTimeout(timer);
        sock.destroy();
      }
    },
  };
}

const REFUSAL_CODE: Readonly<Record<ParserRefusal, ImportFailureCode>> = {
  parse_failed: 'parse_failed',
  unknown_format: 'parse_failed',
  input_too_large: 'input_too_large',
  frame_invalid: 'internal',
  parser_busy: 'parser_unavailable',
  parser_crashed: 'parser_crashed',
  parser_timeout: 'parser_timeout',
};

/** The end frame's largest size: `{"v":1,"id":"<uuid>","end":true,"rows":20000}` is 68 bytes. */
const END_MAX_BYTES = 128;

export type RowsAnswer = { ok: true; rows: unknown[] } | { ok: false; code: ImportFailureCode };

type Doc = Record<string, unknown>;
const asDoc = (bytes: Uint8Array): Doc | null => {
  let v: unknown;
  try {
    v = decodeJson(bytes);
  } catch (e) {
    if (e instanceof FrameInvalid) return null;
    throw e;
  }
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Doc) : null;
};
const keysAre = (d: Doc, keys: readonly string[]): boolean => {
  const k = Object.keys(d);
  return k.length === keys.length && keys.every((x) => k.includes(x));
};
/** A refusal frame's mapped code; null when the frame is not a refusal from this request. */
const refusalOf = (d: Doc, id: string): ImportFailureCode | null =>
  keysAre(d, ['v', 'id', 'ok', 'code']) && d.v === 1 && d.id === id && d.ok === false && typeof d.code === 'string' && (PARSER_REFUSALS as readonly string[]).includes(d.code)
    ? REFUSAL_CODE[d.code as ParserRefusal]
    : null;
const isEnd = (d: Doc, id: string): boolean => keysAre(d, ['v', 'id', 'end', 'rows']) && d.v === 1 && d.id === id && d.end === true;

/**
 * One request to the sandbox (Addendum 3: a head, row frames, an end). Refuses a body over the input cap before sending it. The rows are
 * gathered unchecked and returned only once `end` arrives with their count: all-or-nothing. A close before `end` is parser_crashed; a count
 * that disagrees, or a frame after `end`, is answer_invalid. The writer checks the rows.
 */
export async function requestRows(transport: ParserTransport, input: FetchedInput, deadlineMs: number): Promise<RowsAnswer> {
  if (input.bytes.length > PARSER_INPUT_MAX_BYTES) return { ok: false, code: 'input_too_large' };
  const id = randomUUID();
  const frames = transport.exchange({ v: 1, id, kind: 'transactions', format: input.format }, input.bytes, deadlineMs);
  /** Nothing may follow a refusal or the end (SC7): a further frame is answer_invalid. Read to EOF under the same deadline. */
  const last = async (a: RowsAnswer): Promise<RowsAnswer> => ((await frames.next()).done ? a : { ok: false, code: 'answer_invalid' });
  try {
    const first = await frames.next();
    if (first.done) return { ok: false, code: 'parser_crashed' };
    const head = asDoc(first.value);
    if (head === null) return { ok: false, code: 'answer_invalid' };
    const refused = refusalOf(head, id);
    if (refused !== null) return await last({ ok: false, code: refused });
    if (!keysAre(head, ['v', 'id', 'ok']) || head.v !== 1 || head.id !== id || head.ok !== true) return { ok: false, code: 'answer_invalid' };
    const rows: unknown[] = [];
    for (;;) {
      // At the row cap, the next frame must be the end, which is far under END_MAX_BYTES: a longer one is a further row.
      const r = await frames.next(rows.length === PARSER_ROWS_MAX ? END_MAX_BYTES : undefined);
      if (r.done) return { ok: false, code: 'parser_crashed' };
      const d = asDoc(r.value);
      if (d === null) return { ok: false, code: 'answer_invalid' };
      // Any frame naming `end` is an end: one with a wrong id, count or key is answer_invalid, never taken as a row.
      if (Object.hasOwn(d, 'end')) return !isEnd(d, id) ? { ok: false, code: 'answer_invalid' } : d.rows === rows.length ? await last({ ok: true, rows }) : { ok: false, code: 'answer_invalid' };
      const late = refusalOf(d, id);
      if (late !== null) return await last({ ok: false, code: late });
      if (rows.length === PARSER_ROWS_MAX) return { ok: false, code: 'too_many_rows' };
      rows.push(d);
    }
  } catch (e) {
    if (e instanceof ImportFailure) return { ok: false, code: e.code };
    throw e;
  } finally {
    await frames.return(undefined);
  }
}
