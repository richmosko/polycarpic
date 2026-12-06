import * as fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bindingA, genPair, rmDir, tmpDir, writeKeyring } from '../tests/support.ts';

// S13.5: importing ./open touches no file, even one whose error would be swallowed. The spy wraps the real openSync, so the
// positive case below shows the spy sees the read the keyring reader makes (the fault, a read at import, would be seen the same way).
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  return { ...real, openSync: vi.fn(real.openSync) };
});

describe('importing ./open has no file effect (S6.5, S13.5)', () => {
  it('no openSync call at import; exactly one at createOpener', async () => {
    const open = vi.mocked(fs.openSync);
    open.mockClear();
    const mod = await import('./open.ts');
    expect(open).not.toHaveBeenCalled();
    const dir = tmpDir();
    try {
      const p = await genPair();
      await mod.createOpener(bindingA, writeKeyring(dir, `${p.line('k1')}\n`));
      expect(open).toHaveBeenCalledTimes(1);
    } finally { rmDir(dir); }
  });
  it('importing the index touches no file either, and seal opens none', async () => {
    const open = vi.mocked(fs.openSync);
    open.mockClear();
    const mod = await import('./index.ts');
    const p = await genPair();
    await mod.seal('x', bindingA, { key_id: 'k1', publicKey: p.publicKey });
    expect(open).not.toHaveBeenCalled();
  });
});
