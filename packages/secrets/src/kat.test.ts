import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALG_VERSION, INFO, suite } from './suite.ts';

// S11.2 / S11.3: the public CFRG vector for (0x0020, 0x0001, 0x0002), mode 0, opened through the suite the package builds.
const vec = JSON.parse(readFileSync(new URL('../tests/fixtures/rfc9180-test-vector-x25519-sha256-aes256gcm.json', import.meta.url), 'utf8')) as {
  kem_id: number; kdf_id: number; aead_id: number; mode: number;
  info: string; skRm: string; pkRm: string; enc: string; encryption: { aad: string; pt: string; ct: string };
};
const bytes = (hex: string) => new Uint8Array(Buffer.from(hex, 'hex'));
const PKCS8_X25519 = bytes('302e020100300506032b656e04220420');

async function importSk(hex: string): Promise<CryptoKey> {
  const pkcs8 = new Uint8Array(48);
  pkcs8.set(PKCS8_X25519, 0);
  pkcs8.set(bytes(hex), 16);
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'X25519' }, false, ['deriveBits']);
}

describe('suite.ts constants (S2)', () => {
  it('the vector is the suite this package uses', () => expect([vec.mode, vec.kem_id, vec.kdf_id, vec.aead_id]).toEqual([0, 0x20, 0x01, 0x02]));
  it('INFO is the S2.3 bytes: "polycarpic credential v1"', () => {
    expect(Buffer.from(INFO).toString('hex')).toBe('706f6c796361727069632063726564656e7469616c207631');
    expect(Buffer.from(INFO).toString('utf8')).toBe('polycarpic credential v1');
  });
  it('ALG_VERSION is 1', () => expect(ALG_VERSION).toBe(1));
});

describe('known-answer test (S11.3)', () => {
  it('the suite opens the CFRG ciphertext to the CFRG plaintext, with a non-extractable key', async () => {
    const recipientKey = await importSk(vec.skRm);
    expect(recipientKey.extractable).toBe(false);
    const pt = await suite.open({ recipientKey, enc: bytes(vec.enc), info: bytes(vec.info) }, bytes(vec.encryption.ct), bytes(vec.encryption.aad));
    expect(Buffer.from(pt).toString('hex')).toBe(vec.encryption.pt);
  });
  it('the public key in the vector is the one the scalar derives (the suite KEM agrees with the vector)', async () => {
    const pub = await suite.kem.deserializePublicKey(bytes(vec.pkRm).buffer as ArrayBuffer);
    expect(Buffer.from(await suite.kem.serializePublicKey(pub)).toString('hex')).toBe(vec.pkRm);
  });
  it('a wrong AAD, a wrong info and a flipped ciphertext bit each fail to open (the vector is not vacuous)', async () => {
    const recipientKey = await importSk(vec.skRm);
    const open = (info: Uint8Array, ct: Uint8Array, aad: Uint8Array) => suite.open({ recipientKey, enc: bytes(vec.enc), info }, ct, aad);
    const ct = bytes(vec.encryption.ct);
    const flipped = ct.slice();
    flipped[0] = flipped[0]! ^ 1;
    await expect(open(bytes(vec.info), ct, bytes('00'))).rejects.toThrow();
    await expect(open(INFO, ct, bytes(vec.encryption.aad))).rejects.toThrow();
    await expect(open(bytes(vec.info), flipped, bytes(vec.encryption.aad))).rejects.toThrow();
  });
});
