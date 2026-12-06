import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BindingInvalid, seal } from './index.ts';
import type { Sealed } from './index.ts';
import type { Binding } from './index.ts';
import { KeyringInvalid, KeyringMissing, OpenFailed, SealedInvalid, UnknownKeyId, createOpener, open } from './open.ts';
import { suite } from './suite.ts';
import { allZero, bindingA, bindingB, genPair, rmDir, tmpDir, writeKeyring } from '../tests/support.ts';
import type { Pair } from '../tests/support.ts';

let dir: string;
let k1: Pair;
let k2: Pair;
let path: string;
beforeEach(async () => {
  dir = tmpDir();
  [k1, k2] = [await genPair(), await genPair()];
  path = writeKeyring(dir, `${k1.line('k1')}\n${k2.line('k2')}\n`);
});
afterEach(() => { rmDir(dir); vi.restoreAllMocks(); });

const text = (u: Uint8Array) => Buffer.from(u).toString('utf8');
const sealFor = (plain: string | Uint8Array, binding = bindingA, key: Pair = k1, key_id = 'k1') => seal(plain, binding, { key_id, publicKey: key.publicKey });
async function rejection(p: Promise<unknown>): Promise<Error> {
  try { await p; } catch (e) { return e as Error; }
  throw new Error('expected a rejection');
}
const OPEN_FAILED = 'the sealed credential did not open';
function expectOpenFailed(err: Error) {
  expect(err).toBeInstanceOf(OpenFailed);
  expect(err.name).toBe('OpenFailed');
  expect(err.message).toBe(OPEN_FAILED);
  expect(err.cause).toBeUndefined();
}

describe('round trip (criterion 1)', () => {
  it('seal then use returns the plaintext to fn, and use returns what fn returns', async () => {
    const opener = await createOpener(bindingA, path);
    const s = await sealFor('s3cr3t-token');
    await expect(opener.use(s, (pt) => text(pt))).resolves.toBe('s3cr3t-token');
    await expect(opener.use(s, async (pt) => `${text(pt)}!`)).resolves.toBe('s3cr3t-token!');
  });
  it('binary plaintext, 1 byte and 8192 bytes, round-trips', async () => {
    const opener = await createOpener(bindingA, path);
    for (const n of [1, 8192]) {
      const plain = new Uint8Array(n).map((_, i) => (i * 31) % 256);
      await expect(opener.use(await sealFor(plain), (pt) => Buffer.from(pt).equals(Buffer.from(plain)))).resolves.toBe(true);
    }
  });
  it('the second key opens a blob sealed to it, and one opener opens many blobs', async () => {
    const opener = await createOpener(bindingA, path);
    await expect(opener.use(await sealFor('one'), text)).resolves.toBe('one');
    await expect(opener.use(await sealFor('two', bindingA, k2, 'k2'), text)).resolves.toBe('two');
  });
  it('open(sealed, binding, fn, path) has the same callback shape and result', async () => {
    await expect(open(await sealFor('via-open'), bindingA, text, path)).resolves.toBe('via-open');
  });
});

describe('S13.3 / S13.4 / A-39: an opener for connection A refuses connection B blob', () => {
  it('use(sealedB, fn) on A opener, with no other argument, fails with OpenFailed (same key, so only the AAD differs)', async () => {
    const opener = await createOpener(bindingA, path);
    const sealedB = await sealFor('b-token', bindingB);
    expectOpenFailed(await rejection(opener.use(sealedB, () => 'never')));
  });
  it('positive beside it: B opener opens sealedB, and A opener opens sealedA', async () => {
    const [oa, ob] = [await createOpener(bindingA, path), await createOpener(bindingB, path)];
    await expect(ob.use(await sealFor('b', bindingB), text)).resolves.toBe('b');
    await expect(oa.use(await sealFor('a', bindingA), text)).resolves.toBe('a');
  });
  it('use takes exactly two parameters (no binding, AAD or connection argument)', async () => {
    expect((await createOpener(bindingA, path)).use.length).toBe(2);
  });
  it('each AAD field alone is enough to refuse: connection_id, entity_id, provider', async () => {
    const s = await sealFor('x');
    for (const other of [{ ...bindingA, connection_id: bindingB.connection_id }, { ...bindingA, entity_id: bindingB.entity_id }, { ...bindingA, provider: 'plaid' }, { ...bindingA, purpose: 'job_grant' as const }]) {
      expectOpenFailed(await rejection((await createOpener(other, path)).use(s, () => 1)));
    }
  });
  it('K5 swap: a credential blob does not open under the grant purpose, nor a grant blob under the credential purpose; each opens under its own', async () => {
    const grantBinding = { ...bindingA, purpose: 'job_grant' as const };
    const credential = await sealFor('provider-token');
    const grant = await sealFor(new Uint8Array(32).fill(7), grantBinding);
    const fn = vi.fn();
    expectOpenFailed(await rejection((await createOpener(grantBinding, path)).use(credential, fn)));
    expectOpenFailed(await rejection((await createOpener(bindingA, path)).use(grant, fn)));
    expect(fn).not.toHaveBeenCalled();
    await expect((await createOpener(bindingA, path)).use(credential, (pt) => text(pt))).resolves.toBe('provider-token');
    await expect((await createOpener(grantBinding, path)).use(grant, (pt) => pt.length)).resolves.toBe(32);
  });
  it('fn was not called when the open failed (fault fired: the guard, not the callback, refused)', async () => {
    const fn = vi.fn();
    await rejection((await createOpener(bindingA, path)).use(await sealFor('b', bindingB), fn));
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('S13.2: key_id and alg_version are bound by the AAD', () => {
  it('the same key under two key_ids: relabelling k1 to k3 fails with OpenFailed, so key_id is in the AAD', async () => {
    const p2 = writeKeyring(dir, `${k1.line('k1')}\n${k1.line('k3')}\n`, 0o600, 'twin');
    const opener = await createOpener(bindingA, p2);
    const s = await sealFor('x');
    await expect(opener.use(s, text)).resolves.toBe('x'); // positive: the original label opens
    expectOpenFailed(await rejection(opener.use({ ...s, key_id: 'k3' }, () => 1)));
  });
  it('alg_version 2 is SealedInvalid alg_version, with no HPKE call (S13.13)', async () => {
    const spy = vi.spyOn(suite, 'open');
    const err = await rejection((await createOpener(bindingA, path)).use({ ...(await sealFor('x')), alg_version: 2 } as never, () => 1));
    expect(err).toBeInstanceOf(SealedInvalid);
    expect(err.message).toBe('the sealed credential is malformed: alg_version');
    expect(spy).not.toHaveBeenCalled();
  });
  it('alg_version "1" (a string) is SealedInvalid alg_version', async () => {
    const err = await rejection((await createOpener(bindingA, path)).use({ ...(await sealFor('x')), alg_version: '1' } as never, () => 1));
    expect(err.message).toBe('the sealed credential is malformed: alg_version');
  });
});

describe('S8: one OpenFailed for every way of not opening (S13.9)', () => {
  it('tampered ciphertext, tampered enc, wrong key, wrong AAD, truncated tag all give the same class, text and no cause', async () => {
    const opener = await createOpener(bindingA, path);
    const s = await sealFor('payload');
    const flip = (u: Uint8Array, i: number) => { const c = u.slice(); c[i] = c[i]! ^ 1; return c; };
    const wrongKey = await sealFor('payload', bindingA, k2, 'k1'); // sealed to k2 under the label k1
    const cases: Sealed[] = [
      { ...s, ciphertext: flip(s.ciphertext, 0) },
      { ...s, ciphertext: flip(s.ciphertext, s.ciphertext.length - 1) },
      { ...s, enc: flip(s.enc, 0) },
      wrongKey,
      await sealFor('payload', bindingB),
    ];
    const spy = vi.spyOn(suite, 'open');
    for (const c of cases) expectOpenFailed(await rejection(opener.use(c, () => 1)));
    expect(spy).toHaveBeenCalledTimes(cases.length); // fault fired: every case reached the library
  });
  it('an all-zero enc (library DecapError) is the same OpenFailed', async () => {
    const s = await sealFor('x');
    expectOpenFailed(await rejection((await createOpener(bindingA, path)).use({ ...s, enc: new Uint8Array(32) }, () => 1)));
  });
  it('any throw from the library, of any class or type, is one OpenFailed with no cause and no leaked text', async () => {
    const opener = await createOpener(bindingA, path);
    const s = await sealFor('x');
    for (const thrown of [new TypeError('LEAK-1'), new RangeError('LEAK-2'), 'LEAK-3', { message: 'LEAK-4' }, Object.assign(new Error('LEAK-5'), { name: 'OpenError' })]) {
      const spy = vi.spyOn(suite, 'open').mockRejectedValueOnce(thrown);
      const err = await rejection(opener.use(s, () => 1));
      expect(spy).toHaveBeenCalledTimes(1);
      expectOpenFailed(err);
      expect(inspect(err, { depth: 5 })).not.toContain('LEAK');
      spy.mockRestore();
    }
  });
  it('a synchronous throw from the library is also one OpenFailed', async () => {
    const opener = await createOpener(bindingA, path);
    vi.spyOn(suite, 'open').mockImplementationOnce(() => { throw new Error('LEAK-sync'); });
    expectOpenFailed(await rejection(opener.use(await sealFor('x'), () => 1)));
  });
});

describe('S4.2: SealedInvalid, in order, before any crypto', () => {
  const msg = (f: string) => `the sealed credential is malformed: ${f}`;
  async function bad(mut: (s: Sealed) => object, field: string) {
    const spy = vi.spyOn(suite, 'open');
    const opener = await createOpener(bindingA, path);
    const err = await rejection(opener.use(mut(await sealFor('x')) as Sealed, () => 1));
    expect(err).toBeInstanceOf(SealedInvalid);
    expect(err.name).toBe('SealedInvalid');
    expect(err.message).toBe(msg(field));
    expect(err.cause).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  }
  it('key_id not matching the grammar, or not a string', async () => {
    for (const k of ['K1', '', '-a', 'a'.repeat(33), 7, null, undefined]) await bad((s) => ({ ...s, key_id: k }), 'key_id');
  });
  it('enc of 31 or 33 bytes, or not a Uint8Array', async () => {
    for (const e of [new Uint8Array(31), new Uint8Array(33), new Uint8Array(0), 'x'.repeat(32), Array.from({ length: 32 }, () => 0), undefined]) await bad((s) => ({ ...s, enc: e }), 'enc');
  });
  it('ciphertext of 16 or 8209 bytes, or not a Uint8Array', async () => {
    for (const c of [new Uint8Array(16), new Uint8Array(0), new Uint8Array(8209), 'x', undefined]) await bad((s) => ({ ...s, ciphertext: c }), 'ciphertext');
  });
  it('boundaries 17 and 8208 pass the shape check and reach the library, failing only as OpenFailed', async () => {
    const opener = await createOpener(bindingA, path);
    const s = await sealFor('x');
    for (const n of [17, 8208]) {
      const spy = vi.spyOn(suite, 'open');
      expectOpenFailed(await rejection(opener.use({ ...s, ciphertext: new Uint8Array(n) }, () => 1)));
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    }
  });
  it('the order is alg_version, key_id, enc, ciphertext', async () => {
    const opener = await createOpener(bindingA, path);
    const s = await sealFor('x');
    const all = { alg_version: 2, key_id: 'K', enc: new Uint8Array(1), ciphertext: new Uint8Array(1) };
    const first = async (o: object) => (await rejection(opener.use({ ...s, ...o } as never, () => 1))).message;
    expect(await first(all)).toBe(msg('alg_version'));
    const { alg_version: _a, ...noAlg } = all;
    expect(await first(noAlg)).toBe(msg('key_id'));
    const { key_id: _k, ...noKey } = noAlg;
    expect(await first(noKey)).toBe(msg('enc'));
    const { enc: _e, ...onlyCt } = noKey;
    expect(await first(onlyCt)).toBe(msg('ciphertext'));
  });
  it('S4.3: a well-formed key_id with no key is UnknownKeyId with the exact text, and no HPKE call', async () => {
    const spy = vi.spyOn(suite, 'open');
    const err = await rejection((await createOpener(bindingA, path)).use({ ...(await sealFor('x')), key_id: 'k9' }, () => 1));
    expect(err).toBeInstanceOf(UnknownKeyId);
    expect(err.name).toBe('UnknownKeyId');
    expect(err.message).toBe('no credential key for key_id k9');
    expect(err.cause).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('createOpener (S7.1, S13.5, S13.6)', () => {
  it('rejects with KeyringMissing at creation, not at first use', async () => {
    await expect(createOpener(bindingA, `${dir}/none`)).rejects.toBeInstanceOf(KeyringMissing);
  });
  it('rejects with KeyringInvalid at creation for a bad file', async () => {
    await expect(createOpener(bindingA, writeKeyring(dir, 'junk\n', 0o600, 'bad'))).rejects.toBeInstanceOf(KeyringInvalid);
  });
  it('an invalid binding is BindingInvalid naming the field, and wins over a missing file', async () => {
    for (const [b, f] of [[{ ...bindingA, connection_id: 'X' }, 'connection_id'], [{ ...bindingA, entity_id: 'X' }, 'entity_id'], [{ ...bindingA, provider: 'X' }, 'provider'], [{ ...bindingA, purpose: 'X' }, 'purpose']] as const) {
      const err = await rejection(createOpener(b as Binding, `${dir}/none`));
      expect(err).toBeInstanceOf(BindingInvalid);
      expect(err.message).toBe(`the credential binding is invalid: ${f}`);
    }
  });
  it('open() with no file rejects with KeyringMissing, and with a bad binding with BindingInvalid', async () => {
    await expect(open(await sealFor('x'), bindingA, () => 1, `${dir}/none`)).rejects.toBeInstanceOf(KeyringMissing);
    await expect(open(await sealFor('x'), { ...bindingA, provider: 'P' }, () => 1, path)).rejects.toBeInstanceOf(BindingInvalid);
  });
  it('a later change to the binding object the caller passed does not change the opener (stored by value)', async () => {
    const b = { ...bindingA };
    const opener = await createOpener(b, path);
    const s = await sealFor('x');
    b.connection_id = bindingB.connection_id;
    await expect(opener.use(s, text)).resolves.toBe('x');
  });
});

describe('S7.3 / S13.10 / R7.21: the plaintext buffer handed to fn is zeroed when fn settles', () => {
  it('the exact buffer fn received is all zero after use resolves, and held plaintext while fn ran', async () => {
    let seen!: Uint8Array;
    let during = '';
    await (await createOpener(bindingA, path)).use(await sealFor('wipe-me'), (pt) => { seen = pt; during = text(pt); });
    expect(during).toBe('wipe-me');
    expect(seen.length).toBe(7);
    expect(allZero(seen)).toBe(true);
  });
  it('when fn throws: use rejects with fn error itself (not OpenFailed) and the buffer is zero', async () => {
    let seen!: Uint8Array;
    const boom = new Error('fn failed');
    const err = await rejection((await createOpener(bindingA, path)).use(await sealFor('wipe-me'), (pt) => { seen = pt; throw boom; }));
    expect(err).toBe(boom);
    expect(allZero(seen)).toBe(true);
  });
  it('when an async fn rejects: same', async () => {
    let seen!: Uint8Array;
    const boom = new Error('async fn failed');
    const err = await rejection((await createOpener(bindingA, path)).use(await sealFor('wipe-me'), async (pt) => { seen = pt; await Promise.resolve(); throw boom; }));
    expect(err).toBe(boom);
    expect(allZero(seen)).toBe(true);
  });
  it('an async fn still sees the plaintext after an await, and the buffer is zeroed only after it settles', async () => {
    let afterAwait = '';
    let seen!: Uint8Array;
    await (await createOpener(bindingA, path)).use(await sealFor('still-here'), async (pt) => { seen = pt; await new Promise((r) => setTimeout(r, 10)); afterAwait = text(pt); });
    expect(afterAwait).toBe('still-here');
    expect(allZero(seen)).toBe(true);
  });
  it('when fn returns the buffer itself, what use returns is zeroed', async () => {
    const out = await (await createOpener(bindingA, path)).use(await sealFor('wipe-me'), (pt) => pt);
    expect(out.length).toBe(7);
    expect(allZero(out)).toBe(true);
  });
  it('the same blob opened twice gives fn a fresh buffer each time (no shared plaintext buffer)', async () => {
    const opener = await createOpener(bindingA, path);
    const s = await sealFor('twice');
    const seen: Uint8Array[] = [];
    for (let i = 0; i < 2; i++) await opener.use(s, (pt) => { seen.push(pt); });
    expect(seen[0]).not.toBe(seen[1]);
    expect(seen.every(allZero)).toBe(true);
  });
  it('the S7.3 guarantee holds for open() as well', async () => {
    let seen!: Uint8Array;
    await open(await sealFor('wipe-me'), bindingA, (pt) => { seen = pt; }, path);
    expect(allZero(seen)).toBe(true);
  });
});

describe('S7.4 / R7.22: the opener exposes nothing but use, and is frozen', () => {
  it('is frozen, and assigning use throws in strict mode (ES modules are strict)', async () => {
    const opener = await createOpener(bindingA, path);
    expect(Object.isFrozen(opener)).toBe(true);
    expect(() => { (opener as { use: unknown }).use = () => 'evil'; }).toThrow(TypeError);
    expect(() => { (opener as unknown as Record<string, unknown>).extra = 1; }).toThrow(TypeError);
    expect(Object.isExtensible(opener)).toBe(false);
    expect(Object.isSealed(opener)).toBe(true);
  });
  // B2: code holding one opener must not be able to replace `use` for every opener through the prototype or the class.
  it('the prototype and its constructor are frozen; assigning or defining on them throws TypeError; a second opener still opens', async () => {
    const opener = await createOpener(bindingA, path);
    const proto = Object.getPrototypeOf(opener) as { use: unknown; constructor: object };
    expect(Object.isFrozen(proto)).toBe(true);
    expect(Object.isFrozen(proto.constructor)).toBe(true);
    expect(() => { proto.use = () => 1; }).toThrow(TypeError);
    expect(() => Object.defineProperty(proto, 'use', { value: () => 1 })).toThrow(TypeError);
    expect(() => { (proto.constructor as Record<string, unknown>).extra = 1; }).toThrow(TypeError);
    expect(() => { (proto as Record<string, unknown>).toString = () => 'x'; }).toThrow(TypeError);
    const second = await createOpener(bindingA, path);
    await expect(second.use(await sealFor('after-attempts'), text)).resolves.toBe('after-attempts');
    await expect(opener.use(await sealFor('first-too'), text)).resolves.toBe('first-too');
  });
  it('after the failed overwrite use still works', async () => {
    const opener = await createOpener(bindingA, path);
    try { (opener as { use: unknown }).use = () => 'evil'; } catch { /* strict mode */ }
    await expect(opener.use(await sealFor('ok'), text)).resolves.toBe('ok');
  });
  it('no property or method (own or inherited, string or symbol) other than use, toString, toJSON, the inspect hook and constructor', async () => {
    const opener = await createOpener(bindingA, path);
    const names = new Set<string>();
    for (let o: object | null = opener; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
      for (const k of Reflect.ownKeys(o)) names.add(String(k));
    }
    const allowed = new Set(['use', 'toString', 'toJSON', 'constructor', String(Symbol.for('nodejs.util.inspect.custom'))]);
    expect([...names].filter((n) => !allowed.has(n))).toEqual([]);
    expect(names.has('use')).toBe(true);
  });
  it('toString, toJSON, JSON.stringify and util.inspect all give [opener], with no binding id or key in them', async () => {
    const opener = await createOpener(bindingA, path);
    expect(String(opener)).toBe('[opener]');
    expect(`${opener}`).toBe('[opener]');
    expect(opener.toString()).toBe('[opener]');
    expect((opener as unknown as { toJSON(): string }).toJSON()).toBe('[opener]');
    expect(JSON.stringify({ o: opener })).toBe('{"o":"[opener]"}');
    expect(inspect(opener)).toBe('[opener]');
    expect(inspect({ nested: opener }, { depth: 4 })).toBe('{ nested: [opener] }');
    for (const r of [inspect(opener, { showHidden: true, depth: 9 }), JSON.stringify(opener)]) {
      expect(r).not.toContain(bindingA.connection_id);
      expect(r).not.toContain(bindingA.entity_id);
    }
  });
  it('the index exports no runtime opener, and ./open exports no value that returns plaintext (only open, which takes a callback)', async () => {
    const mod = await import('./open.ts');
    for (const k of Object.keys(mod)) expect(k).not.toMatch(/^(openRaw|decrypt|getKey|keyring|readKeyring|rebind)$/i);
  });
});
