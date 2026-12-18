// One request's parse (POLY-196 ruling §5, SC5, SC12). Spawned fresh per request by the server with an empty environment, cwd `/`, its own
// process group, `--max-old-space-size=32 --v8-pool-size=1 --disallow-code-generation-from-strings`. Reads the header and body frames on
// stdin, writes the answer's frames on stdout as it parses (Addendum 3), exits. The server kills the whole group after the answer or at the deadline.
import { writeFileSync } from 'node:fs';
import { byteReader, decodeJson, encodeFrame, encodeJson, PARSER_HEADER_MAX_BYTES, PARSER_INPUT_MAX_BYTES, ParseError, parseStream, readHeader, UnknownFormat, type ParseAnswerEnd, type ParseAnswerHead } from '@poly/parse';

// SC12: an OOM takes this child, never the server. Written before any input is read; only a missing /proc (not Linux) is passed over.
try {
  writeFileSync('/proc/self/oom_score_adj', '1000');
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
}

const out = process.stdout;
/** Writes one frame, waiting on `drain` when the pipe is full: the child never holds more than one row's bytes. */
const frame = async (v: unknown): Promise<void> => {
  if (!out.write(encodeFrame(encodeJson(v)))) await new Promise<void>((r) => out.once('drain', r));
};
const exit = (): void => void out.write(new Uint8Array(0), () => process.exit(0));

const reader = byteReader(process.stdin);
const len32 = async (): Promise<number> => {
  const b = await reader.read(4);
  return new DataView(b.buffer, b.byteOffset, 4).getUint32(0, false);
};
const hlen = await len32();
if (hlen > PARSER_HEADER_MAX_BYTES) process.exit(65);
const header = readHeader(decodeJson(await reader.read(hlen)));
if (header === null || header.kind !== 'transactions') process.exit(65);
const id = header.id;
const len = await len32();
if (len > PARSER_INPUT_MAX_BYTES) process.exit(65);

// Addendum 3: a head, one frame per row as it is parsed, then the end. A refusal after some rows ends the answer; the worker drops the rows.
let rows: AsyncGenerator<unknown>;
try {
  rows = parseStream(header.format!, reader.stream(len));
} catch (e) {
  if (!(e instanceof UnknownFormat)) throw e;
  await frame({ v: 1, id, ok: false, code: 'unknown_format' } satisfies ParseAnswerHead);
  exit();
  throw e; // not reached: exit() ends the process once the frame is flushed
}
await frame({ v: 1, id, ok: true } satisfies ParseAnswerHead);
let n = 0;
try {
  for await (const row of rows) {
    await frame(row);
    n++;
  }
  await frame({ v: 1, id, end: true, rows: n } satisfies ParseAnswerEnd);
} catch (e) {
  if (!(e instanceof ParseError)) throw e;
  await frame({ v: 1, id, ok: false, code: 'parse_failed' } satisfies ParseAnswerHead);
}
exit();
