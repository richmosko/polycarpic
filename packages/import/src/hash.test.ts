// POLY-64c, K25 (arch-ruling.md section 3 and 8.1 #3, wrong build 11): dedupHash is SHA-256 over u16-big-endian length-prefixed UTF-8 fields,
// 'v1' first, then provider_account_id, then the provider txn id when present, else date, canonical amount, normalized payee and ordinal.
// The golden vectors were computed outside the implementation (a standalone script over the same stated encoding).
import { describe, expect, it } from 'vitest';
import { dedupHash } from './hash.ts';

const PA = '00000000-0000-4000-8000-0000000000aa';
const hex = (u: Uint8Array) => Buffer.from(u).toString('hex');
const S = { providerAccountId: PA, providerTxnId: null, postedDate: '2026-01-05', amount: '-12.5', payee: 'cafe bar', ordinal: 0 } as const;

describe('golden vectors (K25)', () => {
  it('the id path: v1, account id, txn id', () => {
    expect(hex(dedupHash({ providerAccountId: PA, providerTxnId: 'txn-001' }))).toBe('5a6704e2a8b7af0b0672c85d14db1be57141dc6470f5bae03eb147d22216daed');
  });
  it('the structural path: v1, account id, date, amount, payee, ordinal', () => {
    expect(hex(dedupHash(S))).toBe('53abef37bd5cc28d0f58e41f7cadfd0012df75befd26b1a4b09068dea6b972a9');
  });
  it('ordinal 1 gives its own vector (the ordinal is in the hash)', () => {
    expect(hex(dedupHash({ ...S, ordinal: 1 }))).toBe('14310c77e036920c1ad03cc3257bc1114c6f29c9d6f1195801ec0a31187ea1ac');
  });
  it('the result is 32 bytes, a Uint8Array', () => {
    const h = dedupHash(S);
    expect(h).toBeInstanceOf(Uint8Array);
    expect(h.length).toBe(32);
  });
});

describe('normalization', () => {
  const eq = (a: object, b: object) => expect(hex(dedupHash({ ...S, ...a }))).toBe(hex(dedupHash({ ...S, ...b })));
  it('canonical amount: +, trailing fractional zeros and a trailing dot do not change the hash', () => {
    for (const a of ['-12.50', '-12.5000', '-12.5']) eq({ amount: a }, { amount: '-12.5' });
    eq({ amount: '+12.50' }, { amount: '12.5' });
    eq({ amount: '12.' }, { amount: '12' });
    eq({ amount: '12.000' }, { amount: '12' });
  });
  it('-0 is 0 in every spelling, and matches its golden vector', () => {
    for (const a of ['-0', '-0.00', '0.0000', '+0', '0']) expect(hex(dedupHash({ ...S, amount: a })), a).toBe('c019c521699b1448ee34a7fe5724d83aeb2cef3d2ce3d59b18e74ef5725dcb8b');
  });
  it('a different amount is a different hash (positive control for the canonical forms above)', () => {
    expect(hex(dedupHash({ ...S, amount: '-12.51' }))).not.toBe(hex(dedupHash(S)));
    expect(hex(dedupHash({ ...S, amount: '12.5' }))).not.toBe(hex(dedupHash(S)));
  });
  it('payee: case, runs of whitespace and the ends do not change the hash; NFD and NFC are the same', () => {
    eq({ payee: '  CAFE   Bar\t' }, { payee: 'cafe bar' });
    expect(hex(dedupHash({ ...S, amount: '-3', payee: 'café' }))).toBe('76d38062d926769d4943cfbc000135f5097fa3151c080eeef537e669b337fa7a');
    expect(hex(dedupHash({ ...S, amount: '-3', payee: '  CAFÉ ' }))).toBe('76d38062d926769d4943cfbc000135f5097fa3151c080eeef537e669b337fa7a');
  });
  it('a different payee, date, account or ordinal is a different hash', () => {
    const base = hex(dedupHash(S));
    for (const o of [{ payee: 'cafe baz' }, { postedDate: '2026-01-06' }, { providerAccountId: '00000000-0000-4000-8000-0000000000ab' }, { ordinal: 1 }]) expect(hex(dedupHash({ ...S, ...o })), JSON.stringify(o)).not.toBe(base);
  });
});

describe('the two paths', () => {
  // With a txn id the structural fields are not in the hash (they are not even required), so two rows with one id and different dates collide on purpose.
  it('with a txn id, date, amount, payee and ordinal are ignored', () => {
    const id = { providerAccountId: PA, providerTxnId: 'txn-001' };
    expect(hex(dedupHash({ ...id, postedDate: '2026-02-02', amount: '9', payee: 'other', ordinal: 5 } as never))).toBe(hex(dedupHash(id)));
  });
  it('a different txn id, or a txn id in another account, is a different hash', () => {
    const a = hex(dedupHash({ providerAccountId: PA, providerTxnId: 'txn-001' }));
    expect(hex(dedupHash({ providerAccountId: PA, providerTxnId: 'txn-002' }))).not.toBe(a);
    expect(hex(dedupHash({ providerAccountId: '00000000-0000-4000-8000-0000000000ab', providerTxnId: 'txn-001' }))).not.toBe(a);
  });
  it('the id path and the structural path never collide on the same inputs', () => {
    expect(hex(dedupHash({ providerAccountId: PA, providerTxnId: '2026-01-05' }))).not.toBe(hex(dedupHash({ ...S, payee: '', amount: '0', ordinal: 0 })));
  });
});

describe('wrong build 11: a delimiter join', () => {
  // Fields are length-prefixed, so a boundary moved between two fields changes the bytes. Golden pair, computed outside the implementation.
  it('the ambiguity pair (ab, c) and (a, bc) hashes differently, at the two vectors', () => {
    expect(hex(dedupHash({ providerAccountId: 'ab', providerTxnId: 'c' }))).toBe('46d9d7c01308664287259400f9ce9ddec6d4d826583351115c269990eea61f90');
    expect(hex(dedupHash({ providerAccountId: 'a', providerTxnId: 'bc' }))).toBe('100b2e778a9122f64768d49b11ad9740e32d51eef1bd21db566fc7c7808c968b');
  });
});
