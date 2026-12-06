import { describe, expect, it } from 'vitest';
import { encodeAad } from './aad.ts';
import { BindingInvalid } from './errors.ts';

const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const hex = (u: Uint8Array) => Buffer.from(u).toString('hex');
const binding = { connection_id: A, entity_id: B, provider: 'simplefin', purpose: 'credential' as const };

// S3.4: the golden vector, byte for byte (S13.1, S13.2: a JSON or delimiter AAD, or one that omits key_id or alg_version, fails here).
const GOLDEN =
  '02000a63726564656e7469616c002430303030303030302d303030302d343030302d383030302d303030303030303030303031' +
  '002430303030303030302d303030302d343030302d383030302d303030303030303030303032' +
  '000973696d706c6566696e00026b31000131';

describe('encodeAad (S3)', () => {
  it('encodes the golden vector to the 107 bytes of S3.4 with the K5 purpose', () => {
    const aad = encodeAad(binding, 'k1', 1);
    expect(aad).toBeInstanceOf(Uint8Array);
    expect(aad.length).toBe(107);
    expect(aad[0]).toBe(0x02);
    expect(hex(aad)).toBe(GOLDEN);
  });
  it('a different key_id changes the bytes (key_id is in the AAD)', () => expect(hex(encodeAad(binding, 'k2', 1))).not.toBe(GOLDEN));
  it('a different provider, entity_id or connection_id changes the bytes', () => {
    expect(hex(encodeAad({ ...binding, provider: 'plaid' }, 'k1', 1))).not.toBe(GOLDEN);
    expect(hex(encodeAad({ ...binding, entity_id: A }, 'k1', 1))).not.toBe(GOLDEN);
    expect(hex(encodeAad({ ...binding, connection_id: B }, 'k1', 1))).not.toBe(GOLDEN);
  });
  it('a different purpose changes the bytes (K5), and the purpose leads the fields', () => {
    const grant = hex(encodeAad({ ...binding, purpose: 'job_grant' }, 'k1', 1));
    expect(grant).not.toBe(GOLDEN);
    expect(grant.startsWith('020009' + Buffer.from('job_grant').toString('hex'))).toBe(true);
  });
  it('swapping connection_id and entity_id changes the bytes (field order is fixed)', () =>
    expect(hex(encodeAad({ ...binding, connection_id: B, entity_id: A }, 'k1', 1))).not.toBe(GOLDEN));

  describe('S3.3 validation: BindingInvalid names the field, never normalises', () => {
    const run = (b: object, k: unknown, v: unknown) => () => encodeAad(b as never, k as never, v as never);
    const expectInvalid = (fn: () => unknown, field: string) => {
      let err: unknown;
      try { fn(); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(BindingInvalid);
      expect((err as Error).name).toBe('BindingInvalid');
      expect((err as Error).message).toBe(`the credential binding is invalid: ${field}`);
      expect((err as Error).cause).toBeUndefined();
    };
    it('positive: the golden inputs encode without a throw', () => expect(run(binding, 'k1', 1)).not.toThrow());
    it('an upper-case connection_id is refused, not folded (S13.12)', () => expectInvalid(run({ ...binding, connection_id: 'ABCDEF00-0000-4000-8000-000000000001' }, 'k1', 1), 'connection_id'));
    it('an upper-case hex digit in entity_id is refused', () => expectInvalid(run({ ...binding, entity_id: '0000000A-0000-4000-8000-000000000002' }, 'k1', 1), 'entity_id'));
    it('a connection_id that is not a uuid is refused', () => expectInvalid(run({ ...binding, connection_id: 'abc' }, 'k1', 1), 'connection_id'));
    it('a uuid with a trailing space is refused', () => expectInvalid(run({ ...binding, entity_id: `${B} ` }, 'k1', 1), 'entity_id'));
    for (const p of ['', 'Plaid', '1plaid', 'a_b', 'a'.repeat(33), 'é']) it(`provider ${JSON.stringify(p)} is refused`, () => expectInvalid(run({ ...binding, provider: p }, 'k1', 1), 'provider'));
    it('a provider of 32 characters is allowed (boundary)', () => expect(run({ ...binding, provider: `a${'b'.repeat(31)}` }, 'k1', 1)).not.toThrow());
    for (const k of ['', 'K1', '-k', 'k_1', 'k'.repeat(33)]) it(`key_id ${JSON.stringify(k)} is refused`, () => expectInvalid(run(binding, k, 1), 'key_id'));
    it('a key_id of 32 characters is allowed (boundary)', () => expect(run(binding, `k${'1'.repeat(31)}`, 1)).not.toThrow());
    for (const p of ['', 'Credential', 'grant', 'X', 'job_grant ']) it(`purpose ${JSON.stringify(p)} is refused (K5)`, () => expectInvalid(run({ ...binding, purpose: p }, 'k1', 1), 'purpose'));
    it('a missing purpose is refused (K5)', () => {
      const { purpose: _p, ...none } = binding;
      expectInvalid(run(none, 'k1', 1), 'purpose');
    });
    it('positive twin: both purposes encode (K5)', () => {
      for (const purpose of ['credential', 'job_grant']) expect(run({ ...binding, purpose }, 'k1', 1)).not.toThrow();
    });
    it('alg_version "1" (a string) is refused (S13.13)', () => expectInvalid(run(binding, 'k1', '1'), 'alg_version'));
    for (const v of [0, 2, 1.5, -1, Number.NaN, null, undefined]) it(`alg_version ${String(v)} is refused`, () => expectInvalid(run(binding, 'k1', v), 'alg_version'));
  });
});
