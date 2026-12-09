import { encodeAad, isKeyId, validateBinding } from './aad.ts';
import { OpenFailed, SealedInvalid, UnknownKeyId } from './errors.ts';
import { type Keyring, readKeyring, type PublicKeyEntry } from './keyring.ts';
import { INFO, suite } from './suite.ts';
import type { Binding, Opener, Sealed } from './types.ts';

export {
  KeyringInvalid,
  KeyringMissing,
  KeyringUnreadable,
  OpenFailed,
  SealedInvalid,
  UnknownKeyId,
} from './errors.ts';

// The Compose mount target of the worker's keyring secret. `keyringPath` is for tests only.
export const KEYRING_PATH = '/run/secrets/credential_keyring';

class BoundOpener implements Opener {
  readonly #binding: Binding;
  readonly #keyring: Keyring;

  constructor(binding: Binding, keyring: Keyring) {
    this.#binding = { ...binding };
    this.#keyring = keyring;
    Object.freeze(this);
  }

  async use<R>(sealed: Sealed, fn: (plain: Uint8Array) => Promise<R> | R): Promise<R> {
    if (sealed?.alg_version !== 1) throw new SealedInvalid('alg_version');
    if (!isKeyId(sealed.key_id)) throw new SealedInvalid('key_id');
    if (!(sealed.enc instanceof Uint8Array) || sealed.enc.length !== 32) {
      throw new SealedInvalid('enc');
    }
    if (
      !(sealed.ciphertext instanceof Uint8Array) ||
      sealed.ciphertext.length < 17 ||
      sealed.ciphertext.length > 8208
    ) {
      throw new SealedInvalid('ciphertext');
    }
    const recipientKey = this.#keyring.get(sealed.key_id);
    if (recipientKey === undefined) throw new UnknownKeyId(sealed.key_id);
    const aad = encodeAad(this.#binding, sealed.key_id, sealed.alg_version);
    let out: ArrayBuffer;
    try {
      out = await suite.open({ recipientKey, enc: sealed.enc, info: INFO }, sealed.ciphertext, aad);
    } catch {
      throw new OpenFailed();
    }
    // A view over the library's buffer, never a copy: zeroing it wipes the plaintext.
    const plain = new Uint8Array(out);
    try {
      return await fn(plain);
    } finally {
      plain.fill(0);
    }
  }

  toString(): string {
    return '[opener]';
  }

  toJSON(): string {
    return '[opener]';
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return '[opener]';
  }
}

// One opener's methods must not be replaceable for every opener in the process.
Object.freeze(BoundOpener.prototype);
Object.freeze(BoundOpener);

export async function createOpener(
  binding: Binding,
  keyringPath: string = KEYRING_PATH,
): Promise<Opener> {
  validateBinding(binding);
  return new BoundOpener(binding, await readKeyring(keyringPath));
}

export async function open<R>(
  sealed: Sealed,
  binding: Binding,
  fn: (plain: Uint8Array) => Promise<R> | R,
  keyringPath?: string,
): Promise<R> {
  return (await createOpener(binding, keyringPath)).use(sealed, fn);
}

/**
 * The public half of every key in the keyring, in file order, and nothing else. It keeps no reference to the Keyring.
 * Throws exactly what `readKeyring` throws (KeyringMissing, KeyringUnreadable, KeyringInvalid).
 */
export async function loadPublicKeys(
  path: string = KEYRING_PATH,
): Promise<ReadonlyArray<PublicKeyEntry>> {
  return (await readKeyring(path, true)).publicKeys();
}
