// Frames (POLY-196 ruling §5): a uint32 big-endian length, then that many bytes. A request is two frames (header JSON, then the raw body);
// an answer is one JSON frame. A length over the reader's cap is refused from the prefix, before any body byte is read.

export class FrameTooLarge extends Error {
  length: number;
  constructor(length: number) {
    super('frame too large');
    this.name = 'FrameTooLarge';
    this.length = length;
  }
}

/** The stream ended inside a frame, or before a frame that was expected. */
export class FrameTruncated extends Error {
  constructor() {
    super('frame truncated');
    this.name = 'FrameTruncated';
  }
}

/** Bytes that are not well-formed UTF-8, or not JSON. */
export class FrameInvalid extends Error {
  constructor() {
    super('frame invalid');
    this.name = 'FrameInvalid';
  }
}

export function encodeFrame(bytes: Uint8Array): Uint8Array {
  if (bytes.length > 0xffff_ffff) throw new RangeError('encodeFrame: over 4 GiB');
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length, false);
  out.set(bytes, 4);
  return out;
}

/** Reads exact byte counts from an async byte source, keeping what is left over for the next read. */
export interface ByteReader {
  /** Exactly `n` bytes in one new buffer (one copy, never a growing re-copy), or FrameTruncated when the source ends first. */
  read(n: number): Promise<Uint8Array>;
  /** Exactly `n` bytes as they arrive, never gathered: for relaying a body without holding it. FrameTruncated when the source ends first. */
  stream(n: number): AsyncGenerator<Uint8Array>;
}

/** POLY-196 Addendum 3: a chunk queue; bytes are copied once, into the buffer `read` returns, so memory is linear in the frame. */
export function byteReader(source: AsyncIterable<Uint8Array>): ByteReader {
  const it = source[Symbol.asyncIterator]();
  const chunks: Uint8Array[] = [];
  let have = 0;
  const pull = async (): Promise<void> => {
    const r = await it.next();
    if (r.done) throw new FrameTruncated();
    if (r.value.length > 0) {
      chunks.push(r.value);
      have += r.value.length;
    }
  };
  return {
    async read(n) {
      while (have < n) await pull();
      const out = new Uint8Array(n);
      let off = 0;
      while (off < n) {
        const c = chunks[0]!;
        const take = Math.min(c.length, n - off);
        out.set(take === c.length ? c : c.subarray(0, take), off);
        off += take;
        if (take === c.length) chunks.shift();
        else chunks[0] = c.subarray(take);
      }
      have -= n;
      return out;
    },
    async *stream(n) {
      let left = n;
      while (left > 0) {
        if (chunks.length === 0) await pull();
        const c = chunks.shift()!;
        if (c.length <= left) {
          have -= c.length;
          left -= c.length;
          yield c;
        } else {
          chunks.unshift(c.subarray(left));
          have -= left;
          const part = c.subarray(0, left);
          left = 0;
          yield part;
        }
      }
    },
  };
}

const readers = new WeakMap<object, ByteReader>();
const isByteReader = (s: unknown): s is ByteReader => typeof (s as { read?: unknown }).read === 'function' && !(Symbol.asyncIterator in (s as object));

/**
 * One frame from a byte source: a node Readable (or any async byte iterable) or a ByteReader. Successive calls on one source continue where
 * the last frame ended. A length over `max` is refused from the prefix alone, before any body byte is read.
 */
export async function readFrame(stream: ByteReader | AsyncIterable<Uint8Array>, max: number): Promise<Uint8Array> {
  let reader: ByteReader;
  if (isByteReader(stream)) reader = stream;
  else {
    reader = readers.get(stream) ?? byteReader(stream);
    readers.set(stream, reader);
  }
  const p = await reader.read(4);
  const len = new DataView(p.buffer, p.byteOffset, 4).getUint32(0, false);
  if (len > max) throw new FrameTooLarge(len);
  return reader.read(len);
}

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** UTF-8 (fatal) then JSON; FrameInvalid on either. */
export function decodeJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(UTF8.decode(bytes));
  } catch {
    throw new FrameInvalid();
  }
}

export const encodeJson = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
