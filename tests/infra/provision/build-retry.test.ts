// POLY-187 row 13: the provision build times out first, and the retry is shown. A stand-in builder really runs past a short spawn limit,
// so the ETIMEDOUT text matched is Node's own. No Docker: this file imports build-retry.ts only, never box.ts.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILD_TIMEOUT_MS, buildWithRetry, timedOut } from './build-retry.ts';

const dir = mkdtempSync(join(tmpdir(), 'poly187-build-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const LIMIT = 300; // ms; a hung attempt sleeps 30 s, 100x over it, and is killed at the limit
let n = 0;
/** A stand-in builder: attempt i (1-based) runs `steps[i-1]` ('hang' | 'ok' | 'fail'); it counts its own calls in a file. */
function builder(...steps: ('hang' | 'ok' | 'fail')[]) {
  const id = n++, calls = join(dir, `calls-${id}`), f = join(dir, `builder-${id}`);
  const arm = (s: string) => (s === 'hang' ? 'exec sleep 30' : s === 'ok' ? 'echo sha256:built; exit 0' : 'echo "ERROR: apt-get failed" >&2; exit 1');
  writeFileSync(f, `#!/bin/sh\necho x >> '${calls}'\nc=$(wc -l < '${calls}' | tr -d ' ')\ncase "$c" in\n${steps.map((s, i) => `  ${i + 1}) ${arm(s)} ;;`).join('\n')}\nesac\nexit 98\n`);
  chmodSync(f, 0o755);
  return { cmd: f, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).length : 0) };
}

describe('the provision build retries once on a spawn timeout, and only then', () => {
  it('the first attempt times out, the second builds: two attempts, no error  [red if: the retry is removed]', () => {
    const b = builder('hang', 'ok');
    const tries = buildWithRetry(b.cmd, [], LIMIT);
    expect(b.calls()).toBe(2);
    expect(tries.map((t) => t.code)).toEqual([127, 0]);
    expect(timedOut(tries[0]!), tries[0]!.err).toBe(true);
    expect(tries[0]!.err).toMatch(/spawnSync .*builder-\d+ ETIMEDOUT/);
    expect(tries[1]!.out.trim()).toBe('sha256:built');
  });
  it('both attempts time out: it throws, naming the timeout and both attempts, after exactly two  [red if: it retries for ever, or the message loses the timeout]', () => {
    const b = builder('hang', 'hang', 'ok');
    expect(() => buildWithRetry(b.cmd, [], LIMIT)).toThrow(`docker build tests/infra/provision failed (ETIMEDOUT: the build timed out after ${LIMIT / 1000} s, on both attempts)`);
    expect(b.calls()).toBe(2);
  });
  it('a failure that is not a timeout is not retried, and names the build error, not a timeout  [red if: every failure is retried]', () => {
    const b = builder('fail', 'ok');
    let msg = '';
    try { buildWithRetry(b.cmd, [], LIMIT); } catch (e) { msg = String((e as Error).message); }
    expect(b.calls()).toBe(1);
    expect(msg).toMatch(/^docker build tests\/infra\/provision failed: ERROR: apt-get failed/);
    expect(msg).not.toMatch(/ETIMEDOUT/);
  });
  it('a build that succeeds first is run once  [red if: a success is retried]', () => {
    const b = builder('ok', 'ok');
    expect(buildWithRetry(b.cmd, [], LIMIT)).toHaveLength(1);
    expect(b.calls()).toBe(1);
  });
  it('box.ts builds through it with docker and the 240 s limit  [red if: box.ts builds on its own again]', () => {
    expect(BUILD_TIMEOUT_MS).toBe(240_000);
    const box = readFileSync(join(import.meta.dirname, 'box.ts'), 'utf8');
    expect(box).toMatch(/^\s*buildWithRetry\('docker', \['build', '-q', '-t', BOX, join\(ROOT, 'tests', 'infra', 'provision'\)\]\);$/m);
    expect(box).not.toMatch(/sh\('docker', \[?'build'/);
  });
});
