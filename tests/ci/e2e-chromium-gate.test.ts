// POLY-224 ruling Addendum 12 (e2e CI-only under E2): one Chromium probe launch per run; every test skips with the named cause only
// when that launch hits the Mach refusal, the sandbox is detected and CI is unset. Any other state fails the run; any other launch
// failure runs the suite, so its own launches fail it. CI's e2e job shows 0 skips.
//
// decide() is pure and pinned in all four states for three probes. skipThisRun() probes in every process that loads the config and
// keeps no cache, so a preset E2E_GATE_* value with CI set, or outside the sandbox, is no skip (the guard has no switch, as Addendum
// 10 rules for install.sh; Addendum 13). The config is read from source: playwright.config.ts is evaluated
// with a probe launch, so it is not imported here.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decide, sandboxOn, skipThisRun } from '../../apps/web/tests/e2e/chromium-gate';

const ROOT = resolve(__dirname, '..', '..');
const CAUSE = 'e2e: headless Chromium was refused at start (Mach rendezvous), and this is not a local sandboxed shell, so the suite would prove nothing. Run it in CI or outside the sandbox.';
const MACH = { ok: false, stderr: '[1222/122137.753372:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.19370: Permission denied (1100)' };
const OK = { ok: true, stderr: '' };
const OTHER = { ok: false, stderr: 'error while loading shared libraries: libnss3.so: cannot open shared object file' };
const STATES = [
  { ci: false, sandboxed: true },
  { ci: true, sandboxed: true },
  { ci: false, sandboxed: false },
  { ci: true, sandboxed: false },
];

afterEach(() => vi.unstubAllEnvs());

describe('decide(probe, {ci, sandboxed})', () => {
  it('a Mach refusal skips only sandboxed with CI unset  [red if: CI or an unsandboxed machine skips]', () => {
    expect(decide(MACH, { ci: false, sandboxed: true })).toBe('skip');
    for (const s of STATES.slice(1)) expect(() => decide(MACH, s), JSON.stringify(s)).toThrow(CAUSE);
  });

  it('each Mach marker alone is the refusal', () => {
    for (const stderr of ['bootstrap_check_in x', 'MachPortRendezvousServer.1', 'mach_port_rendezvous_mac.cc:159']) {
      expect(decide({ ok: false, stderr }, { ci: false, sandboxed: true }), stderr).toBe('skip');
      expect(() => decide({ ok: false, stderr }, { ci: true, sandboxed: true }), stderr).toThrow(CAUSE);
    }
  });

  it('an ok probe runs in every state', () => {
    for (const s of STATES) expect(decide(OK, s), JSON.stringify(s)).toBe('run');
  });

  it('a launch that fails for another reason runs the suite, so the suite fails on its own launches  [red if: any launch error skips]', () => {
    for (const s of STATES) expect(decide(OTHER, s), JSON.stringify(s)).toBe('run');
  });

  it('an ok probe that printed a Mach-looking warning still runs', () => {
    for (const s of STATES) expect(decide({ ok: true, stderr: MACH.stderr }, s), JSON.stringify(s)).toBe('run');
  });
});

describe('skipThisRun(): a preset E2E_GATE_* is inert', () => {
  const preset = () => { vi.stubEnv('E2E_GATE_PROBED', '1'); vi.stubEnv('E2E_GATE_SKIP', '1'); };
  const outcome = (): string => { try { return skipThisRun() ? 'skip' : 'run'; } catch (e) { return `throw: ${(e as Error).message}`; } };

  it('with CI set, a preset skip cache does not skip  [red if: E2E_GATE_SKIP=1 in the environment skips CI]', () => {
    preset();
    vi.stubEnv('CI', 'true');
    const got = outcome();
    expect(got).not.toBe('skip');
    // where the probe meets the Mach refusal (the sandboxed shell) the run fails with the cause; elsewhere Chromium starts and it runs
    if (sandboxOn()) expect(got).toBe(`throw: ${CAUSE}`);
  });

  it('outside the sandbox, a preset skip cache does not skip', () => {
    if (sandboxOn()) return; // here only the CI arm can be shown; CI's runner is unsandboxed and runs this case
    preset();
    vi.stubEnv('CI', '');
    expect(outcome()).not.toBe('skip');
  });
});

describe('the gate keeps no state between processes (Addendum 13 as amended, a6997feb1)', () => {
  it('no E2E_GATE name exists under apps/web  [red if: a cached answer comes back as a switch]', () => {
    const files = spawnSync('git', ['ls-files', 'apps/web'], { cwd: ROOT, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => existsSync(join(ROOT, f)) && readFileSync(join(ROOT, f)).includes('E2E_GATE'))).toEqual([]);
  });
  it('the gate sets no environment variable', () => {
    expect(readFileSync(join(ROOT, 'apps/web/tests/e2e/chromium-gate.ts'), 'utf8')).not.toMatch(/process\.env(\.\w+|\[[^\]]+\])\s*=(?!=)/);
  });
});

describe('playwright.config.ts uses the gate', () => {
  const cfg = readFileSync(join(ROOT, 'apps/web/playwright.config.ts'), 'utf8');
  it('imports skipThisRun from the gate and branches on it once', () => {
    expect(cfg).toMatch(/import \{[^}]*\bskipThisRun\b[^}]*\} from '\.\/tests\/e2e\/chromium-gate(\.ts)?';/);
    expect(cfg.match(/skipThisRun\(\)/g)?.length).toBe(1);
  });
  it('skip mode: only the skipped-no-chromium project, matching chromium-skipped.spec.ts, and no webServer', () => {
    expect(cfg).toMatch(/^const skipRun = skipThisRun\(\);$/m);
    expect(cfg).toMatch(/projects: skipRun \? \[\{ name: 'skipped-no-chromium', testMatch: \/chromium-skipped\\\.spec\\\.ts\/ \}\] : \[/);
    expect(cfg).toMatch(/webServer: skipRun \? undefined : \{/);
  });
  it('normal mode: the chromium project ignores chromium-skipped.spec.ts', () => {
    expect(cfg).toMatch(/\{ name: 'chromium', testIgnore: \/[^/\n]*chromium-skipped\\\.spec\//);
  });
  it('the skip spec carries the cause and nothing else', () => {
    const spec = readFileSync(join(ROOT, 'apps/web/tests/e2e/chromium-skipped.spec.ts'), 'utf8');
    expect(spec).toMatch(/test\.skip\(/);
    expect(spec).not.toMatch(/page\.|request\./);
  });
});
