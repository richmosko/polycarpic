// POLY-229 / POLY-187 row 13: the provision box build, retried once on a spawn timeout. Its own module, with no side effect on import, so
// build-retry.test.ts can drive it with a stand-in builder that really runs past a short limit (no Docker). box.ts calls it with docker.
import { spawnSync } from 'node:child_process';

export type Attempt = { code: number; out: string; err: string };
export const BUILD_TIMEOUT_MS = 240_000;

function attempt(cmd: string, args: string[], timeoutMs: number): Attempt {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? 127, out: r.stdout ?? '', err: (r.stderr ?? '') + (r.error ? String(r.error) : '') };
}
export const timedOut = (r: Attempt) => /ETIMEDOUT/.test(r.err);

/** Runs the build; a first attempt that hit the spawn timeout is run once more (it reuses the layers the first pulled). A failure that is
 *  not a timeout is real and is not retried. Throws on a final failure, naming the timeout when both attempts hit it. Returns the attempts. */
export function buildWithRetry(cmd: string, args: string[], timeoutMs = BUILD_TIMEOUT_MS, what = 'docker build tests/infra/provision'): Attempt[] {
  const tries = [attempt(cmd, args, timeoutMs)];
  if (tries[0]!.code !== 0 && timedOut(tries[0]!)) tries.push(attempt(cmd, args, timeoutMs));
  const last = tries[tries.length - 1]!;
  if (last.code !== 0) {
    const why = timedOut(last) ? ` (ETIMEDOUT: the build timed out after ${timeoutMs / 1000} s, on both attempts)` : '';
    throw new Error(`${what} failed${why}: ${last.err.slice(-600)}`);
  }
  return tries;
}
