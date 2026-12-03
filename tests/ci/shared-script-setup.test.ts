// POLY-186 criterion 3 -- a workflow step that calls a mode of a shared infra/ci script must sit in a job whose EARLIER steps
// provide what that mode needs. The need is derived from the script itself (image.sh `check` reads the route list through a
// host-side node, so it needs installed packages), never restated here. Runs alone: `vitest run tests/ci/shared-script-setup.test.ts`.
// Shape of "the setup" follows seceng's POLY-186 form ruling (process/cairn/reviews/POLY-186/security-read.md); see needsInstall/provides.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ci, steps, wfPath, type Workflow } from './helpers.ts';

const imageSh = readFileSync(ci('image.sh'), 'utf8');

/** The text of one mode's `case` arm: from `  <mode>)` to the next top-level arm. */
const arm = (script: string, mode: string): string => {
  const m = new RegExp(`^  ${mode}\\)\\n([\\s\\S]*?)(?=^  [a-z-]+\\)\\n|^esac)`, 'm').exec(script);
  return m?.[1] ?? '';
};
/** A mode needs installed packages when its arm runs node on the host (`$(node ...` or a line starting `node`). */
const needsInstall = (script: string, mode: string): boolean => /\$\(\s*node\b|^\s*node\b/m.test(arm(script, mode));
/** An earlier step provides installed packages when it runs a frozen-lockfile pnpm install. */
const provides = (run: string): boolean => /\bpnpm install\b[^\n]*--frozen-lockfile/.test(run);

/** Every violation: `<job>: image.sh <mode> at step <n> has no earlier install step`. */
function violations(w: Workflow, script = imageSh): string[] {
  const out: string[] = [];
  for (const [id, j] of Object.entries(w.jobs ?? {})) {
    const ss = steps(j);
    ss.forEach((s, i) => {
      for (const m of (s.run ?? '').matchAll(/infra\/ci\/image\.sh\s+([a-z-]+)/g)) {
        if (!needsInstall(script, m[1]!)) continue;
        if (!ss.slice(0, i).some((p) => provides(p.run ?? ''))) out.push(`${id}: image.sh ${m[1]} at step ${i + 1} has no earlier install step`);
      }
    });
  }
  return out;
}

const parsed = (t: string) => parse(t) as Workflow;
const fixture = (withInstall: boolean) =>
  parsed(`
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@x
${withInstall ? '      - run: pnpm install --frozen-lockfile\n' : ''}      - run: bash infra/ci/image.sh check "$IMAGE@$DIGEST"
`);

describe('shared-script setup (POLY-186)', () => {
  it('derives the need from image.sh: check needs packages, scan does not  [red if: the derivation stops seeing the host-side node]', () => {
    expect(needsInstall(imageSh, 'check')).toBe(true);
    expect(needsInstall(imageSh, 'scan')).toBe(false);
  });
  it('control: a fixture job with an install step before image.sh check passes  [red if: provides() misses the install]', () => {
    expect(violations(fixture(true))).toEqual([]);
  });
  it('control: a fixture job without one fails  [red if: the checker passes a missing install]', () => {
    expect(violations(fixture(false))).toHaveLength(1);
  });
  it('control: an install AFTER the call does not count  [red if: order is ignored]', () => {
    const w = fixture(true);
    const s = w.jobs.build!.steps!;
    [s[1], s[2]] = [s[2]!, s[1]!];
    expect(violations(w)).toHaveLength(1);
  });
  for (const f of readdirSync(wfPath('')).filter((n) => /\.ya?ml$/.test(n))) {
    it(`${f}: every step calling image.sh check has the setup it needs  [red if: a job calls it with no earlier pnpm install]`, () => {
      expect(violations(parsed(readFileSync(wfPath(f), 'utf8')))).toEqual([]);
    });
  }
});
