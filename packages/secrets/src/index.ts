import { encodeAad } from './aad.ts';
import { PlaintextInvalid, PublicKeyInvalid } from './errors.ts';
import { ALG_VERSION, INFO, suite } from './suite.ts';
import type { Binding, Recipient, Sealed } from './types.ts';

export { BindingInvalid, PlaintextInvalid, PublicKeyInvalid } from './errors.ts';
export type { Binding, Opener, Recipient, Sealed } from './types.ts';

const MAX_PLAINTEXT = 8192;

// Seal a credential to a public key, bound to one connection (S5). Reads no
// file, no environment and holds no state.
export async function seal(
  plain: Uint8Array | string,
  binding: Binding,
  recipient: Recipient,
): Promise<Sealed> {
  const aad = encodeAad(binding, recipient?.key_id, ALG_VERSION);
  const publicKey = recipient.publicKey;
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) {
    throw new PublicKeyInvalid();
  }
  const pt = typeof plain === 'string' ? new TextEncoder().encode(plain) : plain;
  try {
    if (!(pt instanceof Uint8Array) || pt.length < 1 || pt.length > MAX_PLAINTEXT) {
      throw new PlaintextInvalid();
    }
    let out;
    try {
      const recipientPublicKey = await suite.kem.deserializePublicKey(publicKey);
      out = await suite.seal({ recipientPublicKey, info: INFO }, pt, aad);
    } catch {
      throw new PublicKeyInvalid();
    }
    return {
      enc: new Uint8Array(out.enc),
      ciphertext: new Uint8Array(out.ct),
      key_id: recipient.key_id,
      alg_version: ALG_VERSION,
    };
  } finally {
    if (typeof plain === 'string') pt.fill(0);
  }
}
