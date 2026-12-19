// A stand-in parser service on a unix socket, for the worker's client tests (POLY-196 ruling §5). Never imported by shipped code.
// Behaviours: `rows` answers the given rows (or parses the body as fake-rows/1) as a head, row frames and an end; `forever` reads the request and never answers; `dribble`
// sends a valid answer one byte at a time, `dribbleMs` apart; `silent` closes without answering; `crash` answers `parser_crashed`;
// `bytes` writes the given raw bytes as-is (no frame added); `busy` answers `parser_busy` without reading the request.
import { rm } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import type { ParsedRow, ParseHeader } from './contract.ts';
import { byteReader, decodeJson, encodeFrame, encodeJson, readFrame } from './frame.ts';
import { PARSER_HEADER_MAX_BYTES, PARSER_INPUT_MAX_BYTES } from './limits.ts';
import { parseInput } from './parse.ts';

export type FakeParserBehaviour = 'rows' | 'forever' | 'dribble' | 'silent' | 'crash' | 'bytes' | 'busy';

export interface FakeParserOptions {
  path: string;
  behaviour: FakeParserBehaviour;
  /** `rows`: the rows to answer (any value: tests send hostile ones). When absent, the body is parsed as fake-rows/1. */
  rows?: unknown[];
  /** `bytes`: written raw, frame and all, then the socket is closed. */
  bytes?: Uint8Array;
  /** `dribble`: the gap between bytes. Default 50 ms. */
  dribbleMs?: number;
  /** Answer with this id instead of the request's (the id-mismatch case). */
  answerId?: string;
}

export interface ReceivedRequest {
  header: ParseHeader;
  body: Uint8Array;
}

export interface FakeParser {
  path: string;
  /** Every request read whole, in order. */
  received: ReceivedRequest[];
  /** Connections accepted, whether or not a request was read. */
  connections(): number;
  close(): Promise<void>;
}

export async function startFakeParser(opts: FakeParserOptions): Promise<FakeParser> {
  await rm(opts.path, { force: true });
  const received: ReceivedRequest[] = [];
  const sockets = new Set<Socket>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let accepted = 0;

  /** Addendum 3: an ok head, one frame per row, and the end with the count. */
  const streamed = (id: string, rows: readonly unknown[]): Buffer =>
    Buffer.concat([encodeFrame(encodeJson({ v: 1, id, ok: true })), ...rows.map((r) => encodeFrame(encodeJson(r))), encodeFrame(encodeJson({ v: 1, id, end: true, rows: rows.length }))]);
  const answer = (sock: Socket, id: string, body: unknown): void => {
    sock.end(encodeFrame(encodeJson({ v: 1, id: opts.answerId ?? id, ...(body as object) })));
  };

  const handle = async (sock: Socket): Promise<void> => {
    if (opts.behaviour === 'busy') {
      sock.end(encodeFrame(encodeJson({ v: 1, id: opts.answerId ?? '00000000-0000-0000-0000-000000000000', ok: false, code: 'parser_busy' })));
      return;
    }
    if (opts.behaviour === 'bytes') {
      sock.end(opts.bytes ?? new Uint8Array(0));
      return;
    }
    const reader = byteReader(sock);
    const header = decodeJson(await readFrame(reader, PARSER_HEADER_MAX_BYTES)) as ParseHeader;
    const body = await readFrame(reader, PARSER_INPUT_MAX_BYTES);
    received.push({ header, body });
    switch (opts.behaviour) {
      case 'forever':
        return;
      case 'silent':
        sock.end();
        return;
      case 'crash':
        answer(sock, header.id, { ok: false, code: 'parser_crashed' });
        return;
      case 'rows':
        sock.end(streamed(opts.answerId ?? header.id, opts.rows ?? parseInput(header.format ?? '', body)));
        return;
      case 'dribble': {
        const bytes = streamed(opts.answerId ?? header.id, opts.rows ?? parseInput(header.format ?? '', body));
        let i = 0;
        const step = (): void => {
          if (sock.destroyed) return;
          if (i >= bytes.length) {
            sock.end();
            return;
          }
          sock.write(bytes.subarray(i, i + 1));
          i++;
          const t = setTimeout(step, opts.dribbleMs ?? 50);
          timers.add(t);
        };
        step();
        return;
      }
    }
  };

  const server: Server = createServer((sock) => {
    accepted++;
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    sock.on('error', () => undefined);
    handle(sock).catch(() => sock.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.path, () => resolve());
  });

  return {
    path: opts.path,
    received,
    connections: () => accepted,
    async close() {
      for (const t of timers) clearTimeout(t);
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(opts.path, { force: true });
    },
  };
}

export type { ParsedRow };
