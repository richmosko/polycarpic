// One request's parse (POLY-196 ruling §5, SC5, SC12). Spawned fresh per request by the server with an empty environment, cwd `/`, its own
// process group, `--max-old-space-size=64 --v8-pool-size=1 --disallow-code-generation-from-strings`. Reads the header and body frames on
// stdin, writes one answer frame on stdout, exits. The server kills the whole group after the answer or at the deadline.
import { writeFileSync } from 'node:fs';
import { byteReader, decodeJson, encodeFrame, encodeJson, PARSER_HEADER_MAX_BYTES, PARSER_INPUT_MAX_BYTES, ParseError, parseInput, readHeader, UnknownFormat, type ParseAnswer, type ParserRefusal } from '@poly/parse';

// SC12: an OOM takes this child, never the server. Written before any input is read; only a missing /proc (not Linux) is passed over.
try {
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
}

/** A refusal, as one frame. */
const refuse = (id: string, code: ParserRefusal): void => {
  process.stdout.write(encodeFrame(encodeJson({ v: 1, id, ok: false, code } satisfies ParseAnswer)), () => process.exit(0));
};

/**
 * POLY-196 Addendum 3: the answer is encoded row by row and written as a list of buffers, never as one string of the whole answer, so the
 * child's peak is the input, its rows and their bytes, not a second copy of everything as a string.
 */
const answerRows = (id: string, rows: unknown[]): void => {
  const parts: Buffer[] = [];
  let pending = `{"v":1,"id":${JSON.stringify(id)},"ok":true,"rows":[`;
  for (let i = 0; i < rows.length; i++) {
    pending += (i === 0 ? '' : ',') + JSON.stringify(rows[i]);
    rows[i] = undefined; // each row is released once encoded
    if (pending.length >= 65_536) {
      parts.push(Buffer.from(pending));
      pending = '';
    }
  }
  parts.push(Buffer.from(`${pending}]}`));
  let len = 0;
  for (const b of parts) len += b.length;
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(len);
  let left = parts.length + 1;
  const done = (): void => {
    if (--left === 0) process.exit(0);
  };
  process.stdout.write(prefix, done);
  for (const b of parts) process.stdout.write(b, done);
};

const reader = byteReader(process.stdin);
const header = readHeader(decodeJson(await (async () => {
  const len = new DataView((await reader.read(4)).buffer).getUint32(0, false);
  if (len > PARSER_HEADER_MAX_BYTES) process.exit(65);
  return reader.read(len);
})()));
if (header === null || header.kind !== 'transactions') process.exit(65);
const len = new DataView((await reader.read(4)).buffer).getUint32(0, false);
if (len > PARSER_INPUT_MAX_BYTES) process.exit(65);

let rows: unknown[] | null = null;
let code: ParserRefusal | null = null;
try {
  // The body is read in one buffer and goes out of scope with this call: only the rows outlive the parse.
  rows = parseInput(header.format!, await reader.read(len));
} catch (e) {
  if (e instanceof UnknownFormat) code = 'unknown_format';
  else if (e instanceof ParseError) code = 'parse_failed';
  else throw e;
}
if (rows === null) refuse(header.id, code ?? 'parse_failed');
else answerRows(header.id, rows);
