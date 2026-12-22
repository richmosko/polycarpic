// POLY-224 (ruling Addendum 12, E2 extended): the e2e suite needs Chromium, which the shell sandbox refuses at start (Mach rendezvous). One probe launch
// per Playwright run decides: the run skips, naming the cause, only when that launch fails on the Mach refusal, the sandbox is detected and CI is unset.
// Any other state (a launch that works, or fails some other way, or the refusal with CI set / no sandbox) is not a skip: the run goes on and fails by itself,
// or this module throws naming the cause.
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const MACH_RE = /MachPortRendezvousServer|bootstrap_check_in|mach_port_rendezvous/;

/** The shell sandbox is on: a home write is refused with EPERM or EACCES (the probe's own test). */
export function sandboxOn(): boolean {
  const p = join(homedir(), `.sandbox-probe-${process.pid}`);
  try { writeFileSync(p, ''); rmSync(p, { force: true }); return false; } catch (e) { const c = (e as NodeJS.ErrnoException).code; return c === 'EPERM' || c === 'EACCES'; }
}

export type Probe = { ok: boolean; stderr: string };

/** One real Chromium launch, in a child process so a crash cannot take the config down. */
export function probeChromium(): Probe {
  const code = "import { chromium } from '@playwright/test'; const b = await chromium.launch(); await b.close();";
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 60_000, cwd: import.meta.dirname });
  return { ok: r.status === 0, stderr: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
}

/** 'run' (go on), or 'skip' (the named cause); throws when a fault may not skip. Pure in its inputs so a test can pin each state. */
export function decide(probe: Probe, o: { ci: boolean; sandboxed: boolean }): 'run' | 'skip' {
  if (probe.ok || !MACH_RE.test(probe.stderr)) return 'run'; // a launch that works, or fails otherwise, is the run's own business
  if (o.ci || !o.sandboxed) throw new Error('e2e: headless Chromium was refused at start (Mach rendezvous), and this is not a local sandboxed shell, so the suite would prove nothing. Run it in CI or outside the sandbox.');
  return 'skip';
}

/** Used by playwright.config.ts: true when this run must skip. Every process that loads the config (the runner and each worker) probes and decides for itself from
 *  the probe, `CI` and the sandbox: no environment variable carries an answer, so none can be preset to skip the suite. A probe costs one browser launch. */
export function skipThisRun(): boolean {
  const verdict = decide(probeChromium(), { ci: !!process.env.CI, sandboxed: sandboxOn() });
  if (verdict === 'skip' && process.env.TEST_WORKER_INDEX === undefined) { // the runner prints it once; Playwright sets the worker index only in workers
    console.log('e2e: SKIPPED, headless Chromium is refused at start in a sandboxed shell (Mach rendezvous, POLY-224 E2); the suite runs in CI.');
  }
  return verdict === 'skip';
}
