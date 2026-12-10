// POLY-205 qa: ruling.md §3 and §9; security-conditions.md KP7, KP8. N1/N3 (KeyringUnreadable), the `none` placeholder, publicKeys() and loadPublicKeys.
// Red today: KeyringUnreadable, loadPublicKeys and Keyring.publicKeys() do not exist; `none` reads as KeyringInvalid; an open error other than ENOENT reads as KeyringMissing.
import { chmodSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The injected throwing read (N3): node:fs is wrapped so one call to readSync can be made to fail. Every other call is the real one.
const injected = vi.hoisted(() => ({ next: undefined as undefined | ((buf: Buffer) => never), seen: undefined as undefined | Buffer }));
vi.mock('node:fs', async (orig) => {
  const actual = await orig<typeof import('node:fs')>();
  return {
    ...actual,
    readSync: ((fd: number, buf: Buffer, ...rest: unknown[]) => {
      if (injected.next) { const f = injected.next; injected.next = undefined; injected.seen = buf; f(buf); }
      return (actual.readSync as (...a: unknown[]) => number)(fd, buf, ...rest);
    }) as typeof actual.readSync,
  };
});

import * as open from './open.ts';
import { seal } from './index.ts';
import { allZero, bindingA, b64url, genPair, rmDir, tmpDir, writeKeyring } from '../tests/support.ts';

const { KeyringInvalid, KeyringMissing, createOpener } = open;
const KeyringUnreadable = (open as Record<string, any>).KeyringUnreadable as new () => Error;
const loadPublicKeys = (open as Record<string, any>).loadPublicKeys as (path?: string) => Promise<readonly { key_id: string; publicKey: Uint8Array }[]>;
const UNREADABLE = 'the credential keyring file cannot be read';

let dir: string;
beforeEach(() => { dir = tmpDir(); });
afterEach(() => { rmDir(dir); vi.restoreAllMocks(); injected.next = undefined; injected.seen = undefined; });
const reject = async (p: Promise<unknown>): Promise<Error> => { try { await p; } catch (e) { return e as Error; } throw new Error('expected a rejection'); };
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

describe('N1: the open error decides the error', () => {
  it('ENOENT is KeyringMissing [red if: every open error is KeyringMissing]', async () => {
    expect(await reject(loadPublicKeys(join(dir, 'nope')))).toBeInstanceOf(KeyringMissing);
  });
  it.skipIf(isRoot)('mode 0o000 is KeyringUnreadable with the fixed text, no cause, no path [red if: EACCES reads as missing]', async () => {
    const path = writeKeyring(dir, `${(await genPair()).line('k1')}\n`, 0o600);
    chmodSync(path, 0o000);
    const err = await reject(loadPublicKeys(path));
    expect(err).toBeInstanceOf(KeyringUnreadable);
    expect(err.name).toBe('KeyringUnreadable');
    expect(err.message).toBe(UNREADABLE);
    expect(Object.hasOwn(err, 'cause')).toBe(false);
    for (const t of [err.message, String(err.stack), inspect(err, { depth: 5 })]) expect(t).not.toContain(dir);
  });
  it('a symlink loop is KeyringUnreadable (ELOOP) [red if: any open error is missing]', async () => {
    const a = join(dir, 'a'); const b = join(dir, 'b');
    symlinkSync(b, a); symlinkSync(a, b);
    const err = await reject(loadPublicKeys(a));
    expect(err).toBeInstanceOf(KeyringUnreadable);
    expect(err.message).toBe(UNREADABLE);
  });
  it('createOpener answers the same: a symlink loop is KeyringUnreadable, an absent file is KeyringMissing', async () => {
    const a = join(dir, 'a'); const b = join(dir, 'b');
    symlinkSync(b, a); symlinkSync(a, b);
    expect(await reject(createOpener(bindingA, a))).toBeInstanceOf(KeyringUnreadable);
    expect(await reject(createOpener(bindingA, join(dir, 'nope')))).toBeInstanceOf(KeyringMissing);
  });
});

describe('N3: a throwing read zeroes the buffer and escapes as KeyringUnreadable', () => {
  it('the injected failure carries the path and a secret-looking byte pattern; neither survives; buf is all zero [red if: the fs error escapes or buf is left filled]', async () => {
    const p = await genPair();
    const path = writeKeyring(dir, `${p.line('k1')}\n`);
    injected.next = (buf) => { buf.fill(0x41); throw Object.assign(new Error(`EIO: i/o error, read ${path}`), { code: 'EIO' }); };
    const err = await reject(loadPublicKeys(path));
    expect(err).toBeInstanceOf(KeyringUnreadable);
    expect(err.message).toBe(UNREADABLE);
    expect(Object.hasOwn(err, 'cause')).toBe(false);
    for (const t of [err.message, String(err.stack), inspect(err, { depth: 5 }), JSON.stringify(err)]) expect(t).not.toContain(path);
    expect(injected.seen, 'the fault fired').toBeDefined();
    expect(allZero(injected.seen!)).toBe(true);
  });
  it('positive beside it: with no injection the same file loads', async () => {
    const p = await genPair();
    const keys = await loadPublicKeys(writeKeyring(dir, `${p.line('k1')}\n`));
    expect(keys.map((k) => k.key_id)).toEqual(['k1']);
    expect(injected.seen).toBeUndefined();
  });
});

describe('§2: the none placeholder reads as missing, after the file checks', () => {
  for (const body of ['none', 'none\n']) {
    it(`${JSON.stringify(body)} is KeyringMissing [red if: it is KeyringInvalid]`, async () => {
      expect(await reject(createOpener(bindingA, writeKeyring(dir, body, 0o600, 'k2')))).toBeInstanceOf(KeyringMissing);
      expect(await reject(loadPublicKeys(writeKeyring(dir, body)))).toBeInstanceOf(KeyringMissing);
    });
  }
  it('a group-writable none is KeyringInvalid (the mode check runs first)', async () => {
    expect(await reject(loadPublicKeys(writeKeyring(dir, 'none\n', 0o666)))).toBeInstanceOf(KeyringInvalid);
  });
  for (const body of ['None', 'none ', 'none\n\n', 'NONE\n', ' none']) {
    it(`${JSON.stringify(body)} is KeyringInvalid, not missing`, async () => {
      expect(await reject(loadPublicKeys(writeKeyring(dir, body)))).toBeInstanceOf(KeyringInvalid);
    });
  }
  it('the legacy staging placeholder (one base64 line, no key_id) is KeyringInvalid', async () => {
    expect(await reject(loadPublicKeys(writeKeyring(dir, `${Buffer.alloc(32, 1).toString('base64')}\n`)))).toBeInstanceOf(KeyringInvalid);
  });
});

describe('publicKeys() and loadPublicKeys (§3)', () => {
  // RFC 7748 §6.1: private scalar -> public key, fixed vectors (the only tracked key values, as hex; KP20).
  const VEC = [
    { id: 'alice', priv: '77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a', pub: '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a' },
    { id: 'bob', priv: '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb', pub: 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f' },
  ];
  const ringOf = (v: typeof VEC) => v.map((x) => `${x.id} ${b64url(Buffer.from(x.priv, 'hex'))}`).join('\n') + '\n';

  it('the RFC 7748 vectors come out in file order, as frozen {key_id, publicKey} [red if: loadPublicKeys is missing or derives wrongly]', async () => {
    const keys = await loadPublicKeys(writeKeyring(dir, ringOf(VEC)));
    expect(keys.map((k) => [k.key_id, Buffer.from(k.publicKey).toString('hex')])).toEqual(VEC.map((v) => [v.id, v.pub]));
    expect(Object.isFrozen(keys)).toBe(true);
    for (const k of keys) { expect(Object.isFrozen(k)).toBe(true); expect(k.publicKey.length).toBe(32); expect(Object.keys(k).sort()).toEqual(['key_id', 'publicKey']); }
  });
  it('an invalid keyring throws exactly what readKeyring throws, and a missing one KeyringMissing', async () => {
    expect(await reject(loadPublicKeys(writeKeyring(dir, 'k1 short\n')))).toBeInstanceOf(KeyringInvalid);
    expect(await reject(loadPublicKeys(join(dir, 'absent')))).toBeInstanceOf(KeyringMissing);
  });
  it('loadPublicKeys returns nothing private: no scalar bytes in the result, in any encoding [positive control: the scalar is found in the file]', async () => {
    const p = await genPair();
    const path = writeKeyring(dir, `${p.line('k1')}\n`);
    const out = JSON.stringify(await loadPublicKeys(path), (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v));
    expect(JSON.stringify(Buffer.from(p.line('k1')).toString())).toContain(b64url(p.scalar));
    for (const s of [b64url(p.scalar), Buffer.from(p.scalar).toString('hex')]) expect(out).not.toContain(s);
    expect(inspect(await loadPublicKeys(path), { depth: 6 })).not.toContain(b64url(p.scalar));
  });
  it('seal to a derived public key, and a createOpener on the same file opens it [red if: the derivation disagrees with the scalar]', async () => {
    const p = await genPair();
    const path = writeKeyring(dir, `${p.line('k1')}\n`);
    const [k] = await loadPublicKeys(path);
    expect(Buffer.from(k!.publicKey).equals(Buffer.from(p.publicKey))).toBe(true);
    const sealed = await seal('tok', bindingA, k!);
    const opener = await createOpener(bindingA, path);
    await expect(opener.use(sealed, (pt) => Buffer.from(pt).toString())).resolves.toBe('tok');
  });
});
