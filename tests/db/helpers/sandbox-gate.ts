// POLY-224 (ruling Addendum 5, E1-E3): a few db tests cannot run in a sandboxed shell. A test skips locally ONLY when its own refusal is seen
// (listen EPERM, Mach rendezvous refused, ps refused), the shell sandbox is on (a home write refused) and CI is unset. In every other state the fault
// fails the test and names the cause: a runner that drops a socket bind must not skip a test that proves nothing.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';

/** The shell sandbox is on: a home write is refused with EPERM or EACCES (the probe's own test). */
export function sandboxOn(): boolean {
  const p = join(homedir(), `.sandbox-probe-${process.pid}`);
  try { writeFileSync(p, ''); rmSync(p, { force: true }); return false; } catch (e) { const c = (e as NodeJS.ErrnoException).code; return c === 'EPERM' || c === 'EACCES'; }
}

/** May a seen fault skip here? Only in a local sandboxed shell with CI unset. */
export const mayskip = (): boolean => !process.env.CI && sandboxOn();

export function refusalMessage(cause: string): string {
  return `${cause}: the sandbox refused it, and this is not a local sandboxed shell (CI=${process.env.CI ?? 'unset'}), so the test would prove nothing. Run it in CI or outside the sandbox.`;
}

/** Try to bind a Unix socket the way the parser fake does; the refusal text, or null. */
export async function socketRefusal(): Promise<string | null> {
  const dir = mkdtempSync(join(tmpdir(), 'poly224-gate-'));
  try {
    await new Promise<void>((resolve, reject) => { const s = createServer(); s.once('error', reject); s.listen(join(dir, 's.sock'), () => s.close(() => resolve())); });
    return null;
  } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' ? 'listen EPERM (a Unix socket bind)' : null; } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Is `ps` refused? */
export function psRefusal(): string | null {
  const r = spawnSync('ps', ['-o', 'rss=', '-p', String(process.pid)], { encoding: 'utf8' });
  return r.error !== undefined || r.status !== 0 || typeof r.stdout !== 'string' || r.stdout.trim() === '' ? 'ps refused' : null;
}

/** Is a Chromium launch error the sandbox's Mach rendezvous refusal? */
export const isMachRefusal = (message: string): boolean => /MachPortRendezvousServer|bootstrap_check_in/.test(message);

/** File-level gate. `skip` is true when the fault is seen; a failing test is registered when the fault may not skip. */
export function gateFile(fault: string | null): { skip: boolean } {
  if (fault !== null && !mayskip()) it('the sandbox fault is not allowed to skip here', () => { throw new Error(refusalMessage(fault)); });
  return { skip: fault !== null };
}
