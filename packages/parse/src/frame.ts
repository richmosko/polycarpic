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
  /** Exactly `n` bytes, or FrameTruncated when the source ends first. */
  read(n: number): Promise<Uint8Array>;
}

export function byteReader(source: AsyncIterable<Uint8Array>): ByteReader {
  const it = source[Symbol.asyncIterator]();
  let buf = new Uint8Array(0);
  return {
    async read(n) {
      while (buf.length < n) {
        const r = await it.next();
        if (r.done) throw new FrameTruncated();
        const next = new Uint8Array(buf.length + r.value.length);
        next.set(buf, 0);
        next.set(r.value, buf.length);
        buf = next;
      }
      const out = buf.slice(0, n);
      buf = buf.slice(n);
      return out;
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
