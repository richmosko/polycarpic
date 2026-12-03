// POLY-168 (ruling @ ecc85d89 R3.3; seceng P3, P12, P14): `image.sh check` proves the list and its licence are in the release image,
// that the image's node loads the list, and that no list entry reaches the browser bundle. A fake docker records every `run`; the real
// image is checked at the gate and in the CI image job. Titles end [red if: ...].
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ci } from './helpers.ts';
import { ROOT } from './helpers.ts';

/** Runs `image.sh check` with a fake docker. A `run` whose arguments match `failOn` exits 1. Returns each run's arguments as one string. */
function check(failOn = ''): { status: number | null; runs: string[]; stderr: string } {
  const d = mkdtempSync(join(tmpdir(), 'pw-img-'));
  const bin = join(d, 'bin'); mkdirSync(bin);
  const log = join(d, 'runs');
  writeFileSync(join(bin, 'docker'), `#!/usr/bin/env bash
case "$1" in
  run) shift; printf '%s ' "$@" >> "${log}"; printf '\\0' >> "${log}"; if [ -n "$FAIL_ON" ] && printf '%s ' "$@" | grep -qF -- "$FAIL_ON"; then exit 1; fi; exit 0 ;;
  image) printf 'node\\n' ;;
  *) exit 0 ;;
esac
`);
  chmodSync(join(bin, 'docker'), 0o755);
  const r = spawnSync('bash', [ci('image.sh'), 'check', 'polycarpic:ci'], { cwd: ROOT, encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, HOME: d, FAIL_ON: failOn, EXPECTED_ROUTES: '7' } });
  return { status: r.status, stderr: r.stderr, runs: existsSync(log) ? readFileSync(log, 'utf8').split('\0').filter(Boolean) : [] };
}

const CHECKS: [string, string][] = [
  ['the list is in the image', 'common-passwords.txt'],
  ['the SecLists licence is in the image', 'SECLISTS-LICENSE'],
  ["the image's node loads the list", 'commonPasswordList'],
];

describe('image.sh check covers the common-password list', () => {
  it('control: with every docker run passing, the check passes  [red if: image.sh check fails for another reason]', () => {
    const r = check();
    expect(r.status, r.stderr).toBe(0);
    expect(r.runs.length).toBeGreaterThan(0);
  });
  for (const [label, needle] of CHECKS)
    it(`${label}, and a failing run of it fails the check  [red if: the check is dropped, or its exit status is ignored]`, () => {
      expect(check().runs.some((x) => x.includes(needle)), needle).toBe(true);
      expect(check(needle).status, 'a failing check is a failing image check').not.toBe(0);
    });
  it('P14: a fixed list entry is looked for under /app/apps/web/build in a run of its own, with a control that the search can find something, and a failing run fails the check  [red if: the client bundle is not searched]', () => {
    const list = readFileSync(join(ROOT, 'packages/auth/data/common-passwords.txt'), 'utf8').split('\n');
    const words = (x: string) => x.split(/[\s'"=;]+/).filter((w) => w.length >= 10 && list.includes(w));
    const hit = check().runs.find((x) => x.includes('/app/apps/web/build') && /grep/.test(x) && words(x).length > 0);
    expect(hit, 'a run that greps the web build for a listed entry').toBeDefined();
    const entry = words(hit!)[0]!;
    expect(check(entry).status).not.toBe(0);
    expect(hit!.match(/grep/g)!.length, 'a control grep: one that must match, so an empty or wrong path is not read as clean').toBeGreaterThanOrEqual(2);
  });
});
