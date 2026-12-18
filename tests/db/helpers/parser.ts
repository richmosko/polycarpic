// POLY-196: a parser for db tests that run ingest or the real importPoll. @poly/parse's startFakeParser in its `rows` behaviour with no rows
// given parses each body as fake-rows/1, as the real parser does; it listens in a directory of its own (the real server treats any other
// entry in its directory as residue, SC5). `env: true` also points PARSER_SOCKET at it, for the worker's importPoll, until close().
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ParserTransport } from '../../../packages/import/src/parser-client.ts';

export interface TestParser {
  path: string;
  transport: ParserTransport;
  close(): Promise<void>;
}

export async function startTestParser(o: { env?: boolean } = {}): Promise<TestParser> {
  const dir = mkdtempSync(join(tmpdir(), 'poly196-dbparser-'));
  const path = join(dir, 'parser.sock');
  const { startFakeParser } = await import('../../../packages/parse/src/testing.ts');
  const { socketTransport } = await import('../../../packages/import/src/parser-client.ts');
  const fake = await startFakeParser({ path, behaviour: 'rows' });
  const before = process.env.PARSER_SOCKET;
  if (o.env) process.env.PARSER_SOCKET = path;
  return {
    path,
    transport: socketTransport(path),
    close: async () => {
      if (o.env) { if (before === undefined) delete process.env.PARSER_SOCKET; else process.env.PARSER_SOCKET = before; }
      await fake.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
