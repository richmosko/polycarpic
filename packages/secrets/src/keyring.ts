import { createPrivateKey, createPublicKey } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { isKeyId } from './aad.ts';
import { KeyringInvalid, KeyringMissing, KeyringUnreadable } from './errors.ts';

// The only reader of the keyring file (S6). Imported only by open.ts.

const MAX_BYTES = 65536;
const LINE = /^([a-z0-9][a-z0-9-]{0,31}) ([A-Za-z0-9_-]{43})$/;
// PKCS#8 wrapper for an X25519 private key: the 32-byte scalar follows.
const PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
]);

export interface PublicKeyEntry {
  readonly key_id: string;
  readonly publicKey: Uint8Array;
}

export class Keyring {
  readonly #keys: Map<string, CryptoKey>;
  readonly #publicKeys: ReadonlyArray<PublicKeyEntry>;

  constructor(keys: Map<string, CryptoKey>, publicKeys: ReadonlyArray<PublicKeyEntry> = []) {
    this.#keys = keys;
    this.#publicKeys = Object.freeze(
      publicKeys.map((p) => Object.freeze({ key_id: p.key_id, publicKey: p.publicKey })),
    );
    Object.freeze(this);
  }

  /** Public halves only, in file order. */
  publicKeys(): ReadonlyArray<PublicKeyEntry> {
    return this.#publicKeys;
  }

  get(keyId: string): CryptoKey | undefined {
    return this.#keys.get(keyId);
  }

  toString(): string {
    return '[keyring]';
  }

  toJSON(): string {
    return '[keyring]';
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return '[keyring]';
  }
}

function readKeyringBytes(path: string): Buffer {
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch (e) {
    throw (e as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
      ? new KeyringMissing()
      : new KeyringUnreadable();
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new KeyringInvalid('not a regular file');
    if ((st.mode & 0o022) !== 0) throw new KeyringInvalid('writable by group or others');
    if (st.size === 0) throw new KeyringInvalid('empty');
    if (st.size > MAX_BYTES) throw new KeyringInvalid('too large');
    const buf = Buffer.alloc(st.size);
    let got = 0;
    try {
      while (got < buf.length) {
        const n = readSync(fd, buf, got, buf.length - got, got);
        if (n === 0) break;
        got += n;
      }
    } catch {
      buf.fill(0);
      throw new KeyringUnreadable();
    }
    if (got !== buf.length) {
      buf.fill(0);
      throw new KeyringInvalid('empty');
    }
    return buf;
  } finally {
    closeSync(fd);
  }
}

/** `withPublic` derives the public halves (one private KeyObject per key, which JS cannot zero): only loadPublicKeys asks for it. */
export async function readKeyring(path: string, withPublic = false): Promise<Keyring> {
  const file = readKeyringBytes(path);
  const scalars: Buffer[] = [];
  try {
    let text = file.toString('latin1');
    if (text.endsWith('\n')) text = text.slice(0, -1);
    // The ops tool's off switch: after the file checks above, a keyring of exactly `none` is a missing one.
    if (text === 'none') throw new KeyringMissing();
    const lines = text.split('\n');
    const parsed: Array<{ keyId: string; scalar: Buffer }> = [];
    const seen = new Set<string>();
    for (let i = 0; i < lines.length; i++) {
      const m = LINE.exec(lines[i]!);
      const keyId = m?.[1];
      const b64 = m?.[2];
      if (keyId === undefined || b64 === undefined || !isKeyId(keyId) || seen.has(keyId)) {
        throw new KeyringInvalid({ line: i + 1 });
      }
      const scalar = Buffer.from(b64, 'base64url');
      scalars.push(scalar);
      if (scalar.length !== 32 || scalar.toString('base64url') !== b64) {
        throw new KeyringInvalid({ line: i + 1 });
      }
      seen.add(keyId);
      parsed.push({ keyId, scalar });
    }
    const keys = new Map<string, CryptoKey>();
    const publics: PublicKeyEntry[] = [];
    for (const [i, { keyId, scalar }] of parsed.entries()) {
      const pkcs8 = new Uint8Array(PKCS8_PREFIX.length + 32);
      try {
        pkcs8.set(PKCS8_PREFIX, 0);
        pkcs8.set(scalar, PKCS8_PREFIX.length);
        keys.set(
          keyId,
          await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'X25519' }, false, ['deriveBits']),
        );
        if (withPublic) {
          // The one place a private KeyObject exists: it is not bound, returned or logged, and only `x` leaves the expression.
          const x = createPublicKey(
            createPrivateKey({ key: Buffer.from(pkcs8.buffer, pkcs8.byteOffset, pkcs8.length), format: 'der', type: 'pkcs8' }),
          ).export({ format: 'jwk' }).x;
          publics.push({ key_id: keyId, publicKey: new Uint8Array(Buffer.from(x as string, 'base64url')) });
        }
      } catch {
        throw new KeyringInvalid({ line: i + 1 });
      } finally {
        pkcs8.fill(0);
      }
    }
    return new Keyring(keys, publics);
  } finally {
    for (const s of scalars) s.fill(0);
    file.fill(0);
  }
}
