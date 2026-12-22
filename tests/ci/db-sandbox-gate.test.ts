// POLY-224 E1-E3: a sandbox fault skips locally only with CI unset and the sandbox seen; CI set means no skip.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMachRefusal, mayskip, refusalMessage, psRefusal, socketRefusal, sandboxOn } from '../db/helpers/sandbox-gate';

afterEach(() => vi.unstubAllEnvs());

describe('sandbox-gate', () => {
  it('CI set: a fault never skips, whatever the machine', () => {
    vi.stubEnv('CI', 'true');
    expect(mayskip()).toBe(false);
  });
  it('CI unset: a fault may skip exactly when the sandbox is on', () => {
    vi.stubEnv('CI', '');
    expect(mayskip()).toBe(sandboxOn());
  });
  it('the refusal message names the cause and CI', () => {
    vi.stubEnv('CI', 'true');
    expect(refusalMessage('ps refused')).toMatch(/ps refused.*CI=true/);
  });
  it('a Chromium Mach refusal is recognised, another launch error is not', () => {
    expect(isMachRefusal('bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.1: Permission denied')).toBe(true);
    expect(isMachRefusal('Executable does not exist')).toBe(false);
  });
  it('the detectors agree with the shell they run in: a fault is seen only when the sandbox is on', async () => {
    const on = sandboxOn();
    if (!on) { expect(await socketRefusal()).toBeNull(); expect(psRefusal()).toBeNull(); }
    else expect([await socketRefusal(), psRefusal()].some((x) => x !== null)).toBe(true);
  });
});
