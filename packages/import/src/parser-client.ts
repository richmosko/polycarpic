// The worker's side of the parser sandbox (POLY-196 ruling §5). One request per connection: a header frame and a body frame out, one answer
// frame back. The deadline runs from connect to the answer's last byte (never an idle timer). Nothing here reads a row: the writer does.
import { randomUUID } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { connect } from 'node:net';
import { decodeJson, encodeFrame, encodeJson, FrameInvalid, PARSER_ANSWER_MAX_BYTES, PARSER_INPUT_MAX_BYTES, PARSER_REFUSALS, PARSER_ROWS_MAX, type ParseHeader, type ParserRefusal } from '@poly/parse';
import type { FetchedInput } from './adapter.ts';
import { ImportFailure, type ImportFailureCode } from './failure.ts';

export interface ParserTransport {
  /** The answer frame's bytes. Throws ImportFailure (parser_unavailable, parser_timeout, parser_crashed, answer_too_large, answer_invalid). */
  exchange(header: ParseHeader, body: Uint8Array, deadlineMs: number): Promise<Uint8Array>;
}

const UNAVAILABLE = new Set(['ENOENT', 'ECONNREFUSED', 'EACCES', 'ENOTSOCK', 'EAGAIN']);

/** The transport over the sandbox's unix socket. `maxAnswer` is for tests; the worker uses the default. */
export function socketTransport(path: string, maxAnswer: number = PARSER_ANSWER_MAX_BYTES): ParserTransport {
  return {
    exchange: async (header, body, deadlineMs) => {
      // SC6: the parser owns the directory, so the path must be a socket, never a symlink to somewhere else.
      const st = await lstat(path).catch(() => null);
      if (!st?.isSocket()) throw new ImportFailure('parser_unavailable');
      return new Promise<Uint8Array>((resolve, reject) => {
        let settled = false;
        // Addendum 3: chunks are kept as they come and copied once, into the answer, when the frame is whole: linear, never a re-copy.
        const chunks: Buffer[] = [];
        let got = 0;
        let want = -1;
        const sock = connect(path);
        const finish = (err: ImportFailure | null, value?: Uint8Array): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          sock.destroy();
          if (err) reject(err);
          else resolve(value!);
        };
        const timer = setTimeout(() => finish(new ImportFailure('parser_timeout')), deadlineMs);
        sock.on('connect', () => {
          sock.write(encodeFrame(encodeJson(header)));
          sock.write(encodeFrame(body));
        });
        sock.on('data', (chunk: Buffer) => {
          if (settled) return;
          chunks.push(chunk);
          got += chunk.length;
          if (want < 0 && got >= 4) {
            const head = Buffer.concat(chunks, got);
            chunks.length = 0;
            chunks.push(head);
            want = head.readUInt32BE(0);
            if (want > maxAnswer) return finish(new ImportFailure('answer_too_large'));
          }
          if (want >= 0 && got > 4 + want) return finish(new ImportFailure('answer_invalid'));
          if (want >= 0 && got === 4 + want) finish(null, new Uint8Array(Buffer.concat(chunks, got).subarray(4)));
        });
        // A close before any byte is the server dying (parser_crashed, Addendum 1 d); a close inside a frame is answer_invalid. Never no rows.
        const closed = (): void => finish(new ImportFailure(got === 0 ? 'parser_crashed' : 'answer_invalid'));
        sock.on('end', closed);
        sock.on('close', closed);
        sock.on('error', (e: NodeJS.ErrnoException) => {
          if (got === 0 && e.code !== undefined && UNAVAILABLE.has(e.code)) return finish(new ImportFailure('parser_unavailable'));
          closed();
        });
      });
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

export type RowsAnswer = { ok: true; rows: unknown[] } | { ok: false; code: ImportFailureCode };

/** One request to the sandbox. Refuses a body over the input cap before sending it. The rows come back unchecked: the writer checks them. */
export async function requestRows(transport: ParserTransport, input: FetchedInput, deadlineMs: number): Promise<RowsAnswer> {
  if (input.bytes.length > PARSER_INPUT_MAX_BYTES) return { ok: false, code: 'input_too_large' };
  const id = randomUUID();
  let bytes: Uint8Array;
  try {
    bytes = await transport.exchange({ v: 1, id, kind: 'transactions', format: input.format }, input.bytes, deadlineMs);
  } catch (e) {
    if (e instanceof ImportFailure) return { ok: false, code: e.code };
    throw e;
  }
  let doc: unknown;
  try {
    doc = decodeJson(bytes);
  } catch (e) {
    if (e instanceof FrameInvalid) return { ok: false, code: 'answer_invalid' };
    throw e;
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return { ok: false, code: 'answer_invalid' };
  const a = doc as Record<string, unknown>;
  if (a.v !== 1 || a.id !== id) return { ok: false, code: 'answer_invalid' };
  const keys = Object.keys(a);
  if (a.ok === false) {
    if (keys.length !== 4 || !keys.includes('code') || typeof a.code !== 'string' || !(PARSER_REFUSALS as readonly string[]).includes(a.code)) return { ok: false, code: 'answer_invalid' };
    return { ok: false, code: REFUSAL_CODE[a.code as ParserRefusal] };
  }
  if (a.ok !== true || keys.length !== 4 || !Array.isArray(a.rows)) return { ok: false, code: 'answer_invalid' };
  if (a.rows.length > PARSER_ROWS_MAX) return { ok: false, code: 'too_many_rows' };
  return { ok: true, rows: a.rows };
}
