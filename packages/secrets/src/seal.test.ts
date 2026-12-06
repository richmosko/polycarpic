import { afterEach, describe, expect, it, vi } from 'vitest';
import { BindingInvalid, PlaintextInvalid, PublicKeyInvalid, seal } from './index.ts';
import { encodeAad } from './aad.ts';
import { INFO, suite } from './suite.ts';
import { bindingA, genPair } from '../tests/support.ts';

afterEach(() => vi.restoreAllMocks());

async function rejection(p: Promise<unknown>): Promise<Error> {
  try { await p; } catch (e) { return e as Error; }
  throw new Error('expected a rejection');
}
function expectError(err: Error, cls: new (...a: never[]) => Error, name: string, message: string) {
  expect(err).toBeInstanceOf(cls);
  expect(err.name).toBe(name);
  expect(err.message).toBe(message);
  expect(err.cause).toBeUndefined();
}

describe('seal (S4, S5)', () => {
  it('returns { enc (32), ciphertext (plaintext + 16), key_id, alg_version 1 } with Uint8Arrays', async () => {
    const p = await genPair();
    const s = await seal(new Uint8Array(40).fill(7), bindingA, { key_id: 'k1', publicKey: p.publicKey });
    expect(Object.keys(s).sort()).toEqual(['alg_version', 'ciphertext', 'enc', 'key_id']);
    expect(s.enc).toBeInstanceOf(Uint8Array);
    expect(s.enc.length).toBe(32);
    expect(s.ciphertext).toBeInstanceOf(Uint8Array);
    expect(s.ciphertext.length).toBe(56);
    expect(s.key_id).toBe('k1');
    expect(s.alg_version).toBe(1);
  });
  it('two seals of the same input differ in enc and in ciphertext (S5.3)', async () => {
    const p = await genPair();
    const [a, b] = [await seal('same', bindingA, { key_id: 'k1', publicKey: p.publicKey }), await seal('same', bindingA, { key_id: 'k1', publicKey: p.publicKey })];
    expect(Buffer.from(a.enc).equals(Buffer.from(b.enc))).toBe(false);
    expect(Buffer.from(a.ciphertext).equals(Buffer.from(b.ciphertext))).toBe(false);
  });
  it('a string is UTF-8 encoded: its ciphertext is byte length + 16', async () => {
    const p = await genPair();
    const s = await seal('é€', bindingA, { key_id: 'k1', publicKey: p.publicKey });
    expect(s.ciphertext.length).toBe(5 + 16);
  });
  it('a caller Uint8Array is never mutated or zeroed, and nor is the public key', async () => {
    const p = await genPair();
    const plain = new Uint8Array([1, 2, 3, 4]);
    const pub = p.publicKey.slice();
    await seal(plain, bindingA, { key_id: 'k1', publicKey: p.publicKey });
    expect(Array.from(plain)).toEqual([1, 2, 3, 4]);
    expect(Buffer.from(p.publicKey).equals(Buffer.from(pub))).toBe(true);
  });
  // S2.2: "no createSenderContext" is asserted structurally (structure.test.ts): the library's own single-shot seal calls it internally, so a spy cannot tell.
  it('seal uses the single-shot suite.seal exactly once', async () => {
    const p = await genPair();
    const one = vi.spyOn(suite, 'seal');
    await seal('x', bindingA, { key_id: 'k1', publicKey: p.publicKey });
    expect(one).toHaveBeenCalledTimes(1);
  });
  // R7.23: `info` dropped on both sides keeps every round trip green. Seal through the package, open with the suite directly.
  it('the sealed blob opens through the suite with info: INFO and the S3 AAD, and not with info omitted or another info (R7.23)', async () => {
    const p = await genPair();
    const pkcs8 = new Uint8Array(48);
    pkcs8.set(Buffer.from('302e020100300506032b656e04220420', 'hex'), 0);
    pkcs8.set(p.scalar, 16);
    const recipientKey = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'X25519' }, false, ['deriveBits']);
    const s = await seal('info-bound', bindingA, { key_id: 'k1', publicKey: p.publicKey });
    const aad = encodeAad(bindingA, 'k1', 1);
    const plain = await suite.open({ recipientKey, enc: s.enc, info: INFO }, s.ciphertext, aad);
    expect(Buffer.from(plain).toString()).toBe('info-bound');
    await expect(suite.open({ recipientKey, enc: s.enc }, s.ciphertext, aad)).rejects.toThrow();
    await expect(suite.open({ recipientKey, enc: s.enc, info: new TextEncoder().encode('polycarpic credential v2') }, s.ciphertext, aad)).rejects.toThrow();
    await expect(suite.open({ recipientKey, enc: s.enc, info: INFO }, s.ciphertext, encodeAad(bindingA, 'k2', 1))).rejects.toThrow();
  });
  it('seal needs no keyring file: it works while the Compose mount path is absent', async () => {
    const p = await genPair();
    await expect(seal('x', bindingA, { key_id: 'k1', publicKey: p.publicKey })).resolves.toBeDefined();
  });
});

describe('PlaintextInvalid (S4.4)', () => {
  const TEXT = 'the credential plaintext is empty or too long';
  it('positive: 1 byte and 8192 bytes seal', async () => {
    const p = await genPair();
    await expect(seal(new Uint8Array(1), bindingA, { key_id: 'k1', publicKey: p.publicKey })).resolves.toBeDefined();
    const big = await seal(new Uint8Array(8192), bindingA, { key_id: 'k1', publicKey: p.publicKey });
    expect(big.ciphertext.length).toBe(8208);
  });
  it('0 bytes, an empty string, 8193 bytes and an over-long string are refused with the exact text', async () => {
    const p = await genPair();
    const r = { key_id: 'k1', publicKey: p.publicKey };
    for (const plain of [new Uint8Array(0), '', new Uint8Array(8193), 'a'.repeat(8193)]) expectError(await rejection(seal(plain, bindingA, r)), PlaintextInvalid, 'PlaintextInvalid', TEXT);
  });
  it('a string of 4097 two-byte characters is over the byte limit', async () => {
    const p = await genPair();
    expectError(await rejection(seal('é'.repeat(4097), bindingA, { key_id: 'k1', publicKey: p.publicKey })), PlaintextInvalid, 'PlaintextInvalid', TEXT);
  });
  it('the check happens before any crypto', async () => {
    const p = await genPair();
    const spy = vi.spyOn(suite, 'seal');
    await rejection(seal('', bindingA, { key_id: 'k1', publicKey: p.publicKey }));
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('PublicKeyInvalid (S5.2)', () => {
  const TEXT = 'the sealing public key is invalid';
  it('31 and 33 bytes, an empty key and a non-Uint8Array are refused with the exact text', async () => {
    const p = await genPair();
    for (const publicKey of [p.publicKey.slice(1), new Uint8Array(33), new Uint8Array(0), 'not bytes', Array.from(p.publicKey), undefined]) {
      expectError(await rejection(seal('x', bindingA, { key_id: 'k1', publicKey } as never)), PublicKeyInvalid, 'PublicKeyInvalid', TEXT);
    }
  });
  it('the all-zero key and the low-order point u=1 are refused by the KEM and map to PublicKeyInvalid, not a library error', async () => {
    const low = new Uint8Array(32);
    low[0] = 1;
    for (const publicKey of [new Uint8Array(32), low]) {
      expectError(await rejection(seal('x', bindingA, { key_id: 'k1', publicKey })), PublicKeyInvalid, 'PublicKeyInvalid', TEXT);
    }
  });
});

describe('BindingInvalid at seal (S3.3), before the recipient and before crypto', () => {
  const p = genPair();
  it('each bad field is named, and no HPKE call ran', async () => {
    const spy = vi.spyOn(suite, 'seal');
    const { publicKey } = await p;
    const cases: [object, string, string][] = [
      [{ ...bindingA, connection_id: 'ABCDEF00-0000-4000-8000-000000000001' }, 'k1', 'connection_id'],
      [{ ...bindingA, entity_id: 'x' }, 'k1', 'entity_id'],
      [{ ...bindingA, provider: 'Plaid' }, 'k1', 'provider'],
      [{ ...bindingA, purpose: 'X' }, 'k1', 'purpose'],
      [bindingA, 'K1', 'key_id'],
    ];
    for (const [b, key_id, field] of cases) {
      expectError(await rejection(seal('x', b as never, { key_id, publicKey })), BindingInvalid, 'BindingInvalid', `the credential binding is invalid: ${field}`);
    }
    expect(spy).not.toHaveBeenCalled();
  });
  it('a bad binding and a bad public key together: the binding is reported (validated first)', async () => {
    expectError(await rejection(seal('x', { ...bindingA, provider: 'P' }, { key_id: 'k1', publicKey: new Uint8Array(3) })), BindingInvalid, 'BindingInvalid', 'the credential binding is invalid: provider');
  });
});
