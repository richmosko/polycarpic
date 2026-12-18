// POLY-196 (ruling.md @ 954a64fd §5 frame.ts): a frame is a uint32 big-endian length, then that many bytes. readFrame refuses a length over
// its max from the prefix alone, before reading the body. Titles end [red if: <wrong build>]. Red today: packages/parse does not exist.
// Seam @ 6bb8dc495: readFrame(byteReader(source), max); FrameTooLarge over max, FrameTruncated on a short source.
import { PassThrough, Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { byteReader, encodeFrame, FrameTooLarge, FrameTruncated, readFrame } from './frame.ts';

const prefix = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };

describe('encodeFrame', () => {
  it('writes the length big-endian, then the bytes [red if: little-endian, or a length that counts characters]', () => {
    const body = new TextEncoder().encode('é{}'); // 4 UTF-8 bytes, 3 characters
    const f = Buffer.from(encodeFrame(body));
    expect([...f.subarray(0, 4)]).toEqual([0, 0, 0, 4]);
    expect(f.subarray(4)).toEqual(Buffer.from(body));
  });
  it('an empty body is a zero-length frame', () => expect([...Buffer.from(encodeFrame(new Uint8Array(0)))]).toEqual([0, 0, 0, 0]));
});

describe('readFrame', () => {
  it('reads one frame split across many chunks, and leaves the next frame in the stream [red if: it reads past its length]', async () => {
    const a = Buffer.from(encodeFrame(Buffer.from('first')));
    const b = Buffer.from(encodeFrame(Buffer.from('second')));
    const all = Buffer.concat([a, b]);
    const s = byteReader(Readable.from([...all].map((x) => Buffer.from([x]))));
    expect(Buffer.from(await readFrame(s, 100)).toString()).toBe('first');
    expect(Buffer.from(await readFrame(s, 100)).toString()).toBe('second');
  });

  it('a body exactly at max is read [red if: the cap is exclusive]', async () => {
    const s = byteReader(Readable.from([Buffer.from(encodeFrame(Buffer.alloc(64, 0x61)))]));
    expect((await readFrame(s, 64)).length).toBe(64);
  });

  it('a prefix over max is refused at once, with no body sent and the stream left open [red if: the reader waits for the body before checking]', async () => {
    const s = new PassThrough();
    s.write(prefix(65)); // the body never comes and the stream never ends: a reader that waits for it hangs, and this test times out
    await expect(readFrame(byteReader(s), 64)).rejects.toThrow(FrameTooLarge);
  }, 2_000);

  it('a stream that ends inside the prefix or inside the body is refused [red if: a short frame resolves with what arrived]', async () => {
    await expect(readFrame(byteReader(Readable.from([Buffer.from([0, 0])])), 64)).rejects.toThrow(FrameTruncated);
    await expect(readFrame(byteReader(Readable.from([Buffer.concat([prefix(10), Buffer.from('abc')])])), 64)).rejects.toThrow(FrameTruncated);
  });
});
