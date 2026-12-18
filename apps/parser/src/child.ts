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

const out = (answer: ParseAnswer): void => {
  process.stdout.write(encodeFrame(encodeJson(answer)), () => process.exit(0));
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
const body = await reader.read(len);

let code: ParserRefusal | null = null;
let rows: ReturnType<typeof parseInput> = [];
try {
  rows = parseInput(header.format!, body);
} catch (e) {
  if (e instanceof UnknownFormat) code = 'unknown_format';
  else if (e instanceof ParseError) code = 'parse_failed';
  else throw e;
}
out(code === null ? { v: 1, id: header.id, ok: true, rows } : { v: 1, id: header.id, ok: false, code });
