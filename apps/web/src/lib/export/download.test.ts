// POLY-110: the stream reader, the local header read, the re-check's outcomes and the words' formats. No network: fetch is a fake.
import { describe, expect, it } from 'vitest';
import { downloadExport, ExportError, fileNameFor, LineReader } from './download';
import { copyLine, hashShort, jeId, sinceLine } from './format';
import { HEADER_CAP, headOf, readHeaderObject } from './header';
import { recheck } from './recheck';

const enc = new TextEncoder();
const HASH = '9f3a1c2e44b07d91c2e8a6f013d5b7e20a9c4f68e1b3d7025c8f9a4e26d17b04';
const header = { format: 'polycarpic.export', format_version: 1, entity: { id: '5b1e07c2-4d3a-4f8e-9c21-7a6b0e3d9f14', type: 'person', name: 'Mosko' }, exported_at: '2026-12-08T22:03:11.000000Z', marker: '3', head: { journal_number: '214', entry_hash: HASH, alg_version: 1 }, head_reason: null, tables: ['public.ledger_account'], counts: { 'public.ledger_account': 2 }, rows: 2 };
const file = [JSON.stringify(header), '{"table":"public.ledger_account","columns":["id"]}', '{"t":"public.ledger_account","r":["a"]}', '{"t":"public.ledger_account","r":["b"]}', ''].join('\n');

const streamOf = (chunks: Uint8Array[], fail = false) => {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < chunks.length) c.enqueue(chunks[i++]!);
      else if (fail) c.error(new Error('reset'));
      else c.close();
    },
  });
};
const respond = (body: ReadableStream<Uint8Array> | string | null, init: ResponseInit = { status: 200 }) => (async () => new Response(body, init)) as unknown as typeof fetch;
const noop = { signal: new AbortController().signal, onHeader: () => {}, onRows: () => {} };

describe('LineReader', () => {
  it('counts record lines, not table lines, across any chunk split  [red if: a split line is missed, or a table line counted]', () => {
    const bytes = enc.encode(file);
    for (let cut = 1; cut < bytes.length; cut += 7) {
      const r = new LineReader();
      r.feed(bytes.subarray(0, cut));
      r.feed(bytes.subarray(cut));
      expect(r.rows).toBe(2);
      expect(r.header?.rows).toBe(2);
    }
  });
  it('fails on a first line over the 4 KiB cap or one that is not a header  [red if: an oversized or foreign first line is accepted]', () => {
    expect(() => new LineReader().feed(enc.encode(`${'x'.repeat(HEADER_CAP + 1)}\n`))).toThrow(ExportError);
    expect(() => new LineReader().feed(enc.encode('{"a":1}\n'))).toThrow(ExportError);
  });
});

describe('downloadExport', () => {
  it('resolves after a clean end with the header, the row count, the byte count and a name  [red if: any is missing]', async () => {
    const seen: number[] = [];
    const got = await downloadExport('e', { ...noop, onRows: (n) => seen.push(n), fetchFn: respond(streamOf([enc.encode(file.slice(0, 50)), enc.encode(file.slice(50))])) });
    expect(got.bytes).toBe(enc.encode(file).length);
    expect(got.header.rows).toBe(2);
    expect(seen.at(-1)).toBe(2);
    expect(got.fileName).toBe('polycarpic-5b1e07c2-4d3a-4f8e-9c21-7a6b0e3d9f14-20261208T220311Z.jsonl');
    expect(fileNameFor(got.header)).toBe(got.fileName);
  });
  it('a stream error after the first byte is dropped; before any byte, failed  [red if: a broken stream resolves]', async () => {
    await expect(downloadExport('e', { ...noop, fetchFn: respond(streamOf([enc.encode(file.slice(0, 80))], true)) })).rejects.toMatchObject({ kind: 'dropped' });
    await expect(downloadExport('e', { ...noop, fetchFn: respond(streamOf([], true)) })).rejects.toMatchObject({ kind: 'failed' });
  });
  it('maps each refusal by status and code only  [red if: a refusal reads as another]', async () => {
    const body = (status: number, code: string) => respond(JSON.stringify({ code }), { status });
    await expect(downloadExport('e', { ...noop, fetchFn: body(403, 'step_up_required') })).rejects.toMatchObject({ kind: 'step_up_required' });
    await expect(downloadExport('e', { ...noop, fetchFn: body(404, 'not_found') })).rejects.toMatchObject({ kind: 'not_found' });
    await expect(downloadExport('e', { ...noop, fetchFn: body(422, 'export_too_large') })).rejects.toMatchObject({ kind: 'too_big' });
    await expect(downloadExport('e', { ...noop, fetchFn: body(429, 'too_many') })).rejects.toMatchObject({ kind: 'too_many' });
    await expect(downloadExport('e', { ...noop, fetchFn: body(500, 'x') })).rejects.toMatchObject({ kind: 'failed' });
  });
  it('a cancel is dropped  [red if: a cancel reads as a failure]', async () => {
    const c = new AbortController();
    c.abort();
    const f = (async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;
    await expect(downloadExport('e', { ...noop, signal: c.signal, fetchFn: f })).rejects.toMatchObject({ kind: 'dropped' });
  });
});

describe('the local header read', () => {
  it('reads the first line only, within 4 KiB, and refuses a file with no LF there  [red if: more than the first line is read or a long line passes]', async () => {
    expect(await readHeaderObject(new Blob([file]))).toMatchObject({ rows: 2 });
    expect(await readHeaderObject(new Blob([`${JSON.stringify(header)}${' '.repeat(HEADER_CAP)}\n`]))).toBeNull();
    expect(await readHeaderObject(new Blob(['not json\n{}\n']))).toBeNull();
    expect(await readHeaderObject(new Blob(['[1]\n']))).toBeNull();
    expect(await readHeaderObject(new Blob([new Uint8Array([0xff, 0xfe, 10])]))).toBeNull();
  });
  it('a header with a head, with none, and with a malformed one  [red if: a bad head is trusted]', () => {
    expect(headOf(header)).toEqual({ journal_number: '214', entry_hash: HASH, alg_version: 1 });
    expect(headOf({ ...header, head: null })).toBeNull();
    expect(headOf({ ...header, head: { journal_number: 214, entry_hash: HASH, alg_version: 1 } })).toBeUndefined();
  });
});

describe('recheck', () => {
  const post = (status: number, body: unknown) => respond(JSON.stringify(body), { status });
  it('posts the header object and nothing else  [red if: other bytes of the file are sent]', async () => {
    let sent = '';
    const f = (async (_u: string, init: RequestInit) => {
      sent = String(init.body);
      return new Response(JSON.stringify({ result: 'unchanged', journal_number: '214', code: null }));
    }) as unknown as typeof fetch;
    const out = await recheck('e', header, f);
    expect(JSON.parse(sent)).toEqual(header);
    expect(out).toEqual({ kind: 'answer', answer: { result: 'unchanged', journal_number: '214', code: null } });
  });
  it('413 and 400 are unreadable; other failures are failed  [red if: a body-cap refusal reads as a result]', async () => {
    expect(await recheck('e', header, post(413, { code: 'too_large' }))).toEqual({ kind: 'unreadable' });
    expect(await recheck('e', header, post(400, { code: 'invalid' }))).toEqual({ kind: 'unreadable' });
    expect(await recheck('e', header, post(500, {}))).toEqual({ kind: 'failed' });
    expect(await recheck('e', header, post(200, { result: 'bogus' }))).toEqual({ kind: 'failed' });
  });
});

describe('formats', () => {
  it('reads as the design does  [red if: a form drifts]', () => {
    expect(jeId('214')).toBe('JE-000214');
    expect(hashShort(HASH)).toBe('9f3a1c2e…26d17b04');
    expect(copyLine('214', 1, HASH)).toBe(`JE-000214 v1 ${HASH}`);
    expect(sinceLine(214, 251)).toBe('37 entries posted since (JE-000215 to JE-000251) aren’t in it.');
    expect(sinceLine(214, 215)).toBe('1 entry posted since (JE-000215) isn’t in it.');
    expect(sinceLine(214, 214)).toBeNull();
    expect(sinceLine(null, 3, 'covered by this file')).toBe('3 entries posted since (JE-000001 to JE-000003) aren’t covered by this file.');
  });
});
