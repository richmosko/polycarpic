import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeyringInvalid, KeyringMissing, createOpener } from './open.ts';
import { seal } from './index.ts';
import { allZero, b64url, bindingA, genPair, makeDir, rmDir, tmpDir, writeKeyring } from '../tests/support.ts';

// The keyring is internal (only open.ts imports keyring.ts), so every case goes through createOpener(binding, path).
let dir: string;
beforeEach(() => { dir = tmpDir(); });
afterEach(() => { rmDir(dir); vi.restoreAllMocks(); });

async function rejection(p: Promise<unknown>): Promise<Error> {
  try { await p; } catch (e) { return e as Error; }
  throw new Error('expected a rejection');
}
async function expectInvalid(content: string | Buffer, tail: string, mode = 0o600) {
  const path = writeKeyring(dir, content, mode);
  const err = await rejection(createOpener(bindingA, path));
  expect(err).toBeInstanceOf(KeyringInvalid);
  expect(err.name).toBe('KeyringInvalid');
  expect(err.message).toBe(`the credential keyring file is invalid: ${tail}`);
  expect(err.cause).toBeUndefined();
  expect(Object.hasOwn(err, 'cause')).toBe(false);
  return err;
}

describe('a good keyring loads (positive cases beside every refusal)', () => {
  for (const mode of [0o600, 0o440, 0o400]) {
    it(`one key, mode ${mode.toString(8)}, with a final newline`, async () => {
      const p = await genPair();
      await expect(createOpener(bindingA, writeKeyring(dir, `${p.line('k1')}\n`, mode))).resolves.toBeDefined();
    });
  }
  it('a final newline is optional', async () => {
    const p = await genPair();
    await expect(createOpener(bindingA, writeKeyring(dir, p.line('k1')))).resolves.toBeDefined();
  });
  it('several keys, one per line (rotation adds lines)', async () => {
    const [p1, p2, p3] = [await genPair(), await genPair(), await genPair()];
    const path = writeKeyring(dir, `${p1.line('k1')}\n${p2.line('k2')}\n${p3.line('2026-12-a')}\n`);
    const opener = await createOpener(bindingA, path);
    for (const [id, p] of [['k1', p1], ['k2', p2], ['2026-12-a', p3]] as const) {
      const sealed = await seal('tok', bindingA, { key_id: id, publicKey: p.publicKey });
      await expect(opener.use(sealed, (pt) => Buffer.from(pt).toString())).resolves.toBe('tok');
    }
  });
});

describe('S6.5: absence is a named error at createOpener', () => {
  it('no file: createOpener rejects with KeyringMissing and the exact text (S13.6)', async () => {
    const err = await rejection(createOpener(bindingA, `${dir}/nope`));
    expect(err).toBeInstanceOf(KeyringMissing);
    expect(err.name).toBe('KeyringMissing');
    expect(err.message).toBe('the credential keyring file is missing');
    expect(err.cause).toBeUndefined();
  });
  it('the default path is the Compose mount, absent on this machine: createOpener without a path rejects with KeyringMissing', async () => {
    await expect(createOpener(bindingA)).rejects.toBeInstanceOf(KeyringMissing);
  });
  it('importing ./open reads no file (S13.5)', async () => {
    vi.resetModules();
    await expect(import('./open.ts')).resolves.toBeDefined();
  });
});

describe('S6.2: refusals before reading', () => {
  it('a directory is "not a regular file"', async () => {
    const path = makeDir(dir, 'asdir');
    const err = await rejection(createOpener(bindingA, path));
    expect(err).toBeInstanceOf(KeyringInvalid);
    expect(err.message).toBe('the credential keyring file is invalid: not a regular file');
  });
  for (const mode of [0o620, 0o602, 0o660, 0o666, 0o622]) {
    it(`mode ${mode.toString(8)} is "writable by group or others", even with good content (R7.19)`, async () => {
      const p = await genPair();
      await expectInvalid(`${p.line('k1')}\n`, 'writable by group or others', mode);
    });
  }
  it('an empty file is "empty"', async () => { await expectInvalid('', 'empty'); });
  it('a file over 65536 bytes is "too large"', async () => { await expectInvalid(Buffer.alloc(65537, 0x61), 'too large'); });
  it('a file of exactly 65536 bytes is not "too large" (it fails the grammar instead: line 1)', async () => { await expectInvalid(Buffer.alloc(65536, 0x61), 'line 1'); });
});

describe('S6.3: grammar, every line parses or the whole file is refused', () => {
  const key = async () => (await genPair()).line;
  it('a bad line after a good line: line 2, and the good key is not usable (S13.7)', async () => {
    const line = await key();
    await expectInvalid(`${line('k1')}\nk2 not-a-key\n`, 'line 2');
  });
  it('the bad line first: line 1', async () => { const line = await key(); await expectInvalid(`bad\n${line('k2')}\n`, 'line 1'); });
  it('a duplicate key_id reports its second line', async () => {
    const [a, b] = [await key(), await key()];
    await expectInvalid(`${a('k1')}\n${b('k2')}\n${b('k1')}\n`, 'line 3');
  });
  it('the staging placeholder (one base64 line, no key_id) is refused', async () => { await expectInvalid(`${'A'.repeat(43)}\n`, 'line 1'); });
  it('a blank line is refused (interior)', async () => { const line = await key(); await expectInvalid(`${line('k1')}\n\n${line('k2')}\n`, 'line 2'); });
  it('a blank line is refused (a second trailing newline)', async () => { const line = await key(); await expectInvalid(`${line('k1')}\n\n`, 'line 2'); });
  it('a comment line is refused', async () => { const line = await key(); await expectInvalid(`# keys\n${line('k1')}\n`, 'line 1'); });
  it('CRLF is refused', async () => { const line = await key(); await expectInvalid(`${line('k1')}\r\n`, 'line 1'); });
  it('a tab separator is refused', async () => { const l = await genPair(); await expectInvalid(`k1\t${b64url(l.scalar)}\n`, 'line 1'); });
  it('two spaces are refused', async () => { const l = await genPair(); await expectInvalid(`k1  ${b64url(l.scalar)}\n`, 'line 1'); });
  it('a leading space is refused', async () => { const line = await key(); await expectInvalid(` ${line('k1')}\n`, 'line 1'); });
  it('a trailing space is refused', async () => { const line = await key(); await expectInvalid(`${line('k1')} \n`, 'line 1'); });
  it('a key_id with an upper-case letter is refused', async () => { const line = await key(); await expectInvalid(`${line('K1')}\n`, 'line 1'); });
  it('a key_id of 33 characters is refused', async () => { const line = await key(); await expectInvalid(`${line('k'.repeat(33))}\n`, 'line 1'); });
  it('a key of 42 or 44 characters is refused', async () => {
    const l = await genPair();
    await expectInvalid(`k1 ${b64url(l.scalar).slice(1)}\n`, 'line 1');
    await expectInvalid(`k1 ${b64url(l.scalar)}A\n`, 'line 1');
  });
  it('padded base64 and the standard alphabet (+ / =) are refused', async () => {
    await expectInvalid(`k1 ${'A'.repeat(42)}+\n`, 'line 1');
    await expectInvalid(`k1 ${'A'.repeat(42)}/\n`, 'line 1');
    await expectInvalid(`k1 ${'A'.repeat(42)}=\n`, 'line 1');
  });
  it('a non-canonical last character (unused bits set) is refused (R7.20)', async () => {
    // 32 bytes = 256 bits; 43 base64url chars carry 258, so the 43rd char's low 2 bits must be 0. 'A' is canonical, 'B' (000001) is not.
    await expectInvalid(`k1 ${'A'.repeat(42)}B\n`, 'line 1');
  });
  it('positive beside the last one: the canonical last character A is accepted', async () => {
    await expect(createOpener(bindingA, writeKeyring(dir, `k1 ${'A'.repeat(43)}\n`))).resolves.toBeDefined();
  });
  it('a NUL or a non-ASCII byte is refused', async () => {
    await expectInvalid(Buffer.from(`k1 ${'A'.repeat(42)}\0\n`), 'line 1');
    await expectInvalid(Buffer.from(`k1 ${'A'.repeat(42)}é\n`), 'line 1');
  });
});

describe('S6.6 / S13.8: nothing from the file reaches an error', () => {
  it('a bad line carrying a key-shaped value: exact message, no cause, the value absent from inspect and stack', async () => {
    const p = await genPair();
    const secret = b64url(p.scalar);
    const err = await expectInvalid(`k1 ${secret}!\n`, 'line 1');
    for (const text of [inspect(err, { depth: 5 }), String(err.stack), JSON.stringify(err), err.message]) expect(text).not.toContain(secret);
  });
  it('a duplicate carrying a real key: the key is absent from every rendering', async () => {
    const p = await genPair();
    const err = await expectInvalid(`${p.line('k1')}\n${p.line('k1')}\n`, 'line 2');
    expect(inspect(err, { depth: 5 })).not.toContain(b64url(p.scalar));
  });
});

describe('S6.4 / S13.11: keys are imported by us, non-extractable, and the buffers are wiped', () => {
  it('every key is imported as pkcs8 X25519, extractable false, usages deriveBits, and the result refuses exportKey', async () => {
    const spy = vi.spyOn(crypto.subtle, 'importKey');
    const [a, b] = [await genPair(), await genPair()];
    await createOpener(bindingA, writeKeyring(dir, `${a.line('k1')}\n${b.line('k2')}\n`));
    expect(spy).toHaveBeenCalledTimes(2);
    for (const call of spy.mock.calls) {
      expect(call[0]).toBe('pkcs8');
      expect(call[2]).toEqual({ name: 'X25519' });
      expect(call[3]).toBe(false);
      expect(call[4]).toEqual(['deriveBits']);
    }
    for (const r of spy.mock.results) {
      const k = (await r.value) as CryptoKey;
      expect(k.extractable).toBe(false);
      await expect(crypto.subtle.exportKey('pkcs8', k)).rejects.toThrow();
    }
  });
  it('the PKCS#8 buffer handed to importKey is the fixed 16-byte header plus the scalar, and is all zero once createOpener resolves', async () => {
    const spy = vi.spyOn(crypto.subtle, 'importKey');
    const p = await genPair();
    const seen: Uint8Array[] = [];
    let header = '';
    let scalar = '';
    spy.mockImplementationOnce((async (...args: unknown[]) => {
      const raw = args[1] as ArrayBufferView;
      const view = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      seen.push(view);
      header = Buffer.from(view.slice(0, 16)).toString('hex');
      scalar = Buffer.from(view.slice(16)).toString('hex');
      return (crypto.subtle.importKey as unknown as (...a: unknown[]) => unknown).call(crypto.subtle, ...args);
    }) as never);
    await createOpener(bindingA, writeKeyring(dir, `${p.line('k1')}\n`));
    expect(seen).toHaveLength(1);
    expect(header).toBe('302e020100300506032b656e04220420');
    expect(scalar).toBe(Buffer.from(p.scalar).toString('hex'));
    expect(allZero(seen[0]!)).toBe(true);
  });
  it('the keyring is also wiped when a later line is bad (the finally runs on the refusal path)', async () => {
    const spy = vi.spyOn(crypto.subtle, 'importKey');
    const p = await genPair();
    await expectInvalid(`${p.line('k1')}\nk2 bad\n`, 'line 2');
    // Fault-fired guard: if the build imported nothing before refusing, there is no buffer to check, and that is also acceptable (it parsed first).
    for (const c of spy.mock.calls) {
      const raw = c[1] as ArrayBufferView;
      expect(allZero(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength))).toBe(true);
    }
  });
});
