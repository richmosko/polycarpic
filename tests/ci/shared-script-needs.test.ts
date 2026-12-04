// POLY-184 A2 with seceng's S7: the setup comparison of tests/ci/shared-script-setup.test.ts (host node / pnpm after an install) is extended to the other
// thing a shared infra/ci script needs from its job: the Trivy binary. The scripts are DISCOVERED from the `run:` bodies of every workflow in
// .github/workflows (followed through nested infra/ci calls), never from a list kept here; a script mode that runs `trivy` at command position needs an
// earlier `bash infra/ci/install-trivy.sh` step in the same job (same or no `if:`), in whichever workflow calls it.
// Why not more kinds: image.sh build/check/sbom and the other scripts need docker or git, which every ubuntu runner has; `compose` is installed by its own
// pinned step and checked by a following step (tests/ci/compose-pin.test.ts). The host-node/pnpm need stays in shared-script-setup.test.ts, which already
// walks every workflow and every infra/ci script generically.
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/shared-script-needs.test.ts --exclude '.claude/**'
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ci, steps, wfPath, type Job, type Workflow } from './helpers.ts';

const callRe = /infra\/ci\/([\w.-]+)(?:[ \t]+([a-z][a-z-]*))?/g;
const uncommented = (b: string) => b.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const realScript = (f: string) => (existsSync(ci(f)) ? readFileSync(ci(f), 'utf8') : undefined);
const arm = (script: string, mode: string | undefined): string => {
  if (!/^\s*case\b/m.test(script)) return script;
  return new RegExp(`^  ${mode ?? '-'}\\)\\n([\\s\\S]*?)(?=^  [a-z*-]+\\)|^esac)`, 'm').exec(script)?.[1] ?? '';
};
const TRIVY = /(?:^|[;&|(]|\$\()\s*trivy\b/;
const runsTrivy = (body: string) => uncommented(body).split('\n').some((l) => TRIVY.test(l));

/** Every `<script> <mode>` reachable from a shell body, through nested infra/ci calls. */
function calls(body: string, scriptOf: (f: string) => string | undefined, seen = new Set<string>()): { file: string; mode: string }[] {
  const out: { file: string; mode: string }[] = [];
  for (const m of uncommented(body).matchAll(callRe)) {
    const [, file, mode = ''] = m as unknown as [string, string, string | undefined];
    const key = `${file} ${mode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ file, mode });
    const src = scriptOf(file);
    if (src !== undefined && !/\.m?js$/.test(file)) out.push(...calls(arm(src, mode), scriptOf, seen));
  }
  return out;
}
const needsTrivy = (c: { file: string; mode: string }, scriptOf: (f: string) => string | undefined) => {
  const src = scriptOf(c.file);
  return src !== undefined && !/\.m?js$/.test(c.file) && runsTrivy(arm(src, c.mode));
};
const installsTrivy = (s: { run?: string }) => /(?:^|\s)bash infra\/ci\/install-trivy\.sh\b/.test(s.run ?? '');

/** Violations: a step whose script mode runs trivy with no earlier install-trivy step in its job (same or no `if:`). */
function trivyViolations(w: Workflow, scriptOf = realScript): string[] {
  const out: string[] = [];
  for (const [id, j] of Object.entries(w.jobs ?? {}) as [string, Job][]) {
    const ss = steps(j);
    ss.forEach((s, i) => {
      if (installsTrivy(s)) return;
      if (calls(s.run ?? '', scriptOf).some((c) => needsTrivy(c, scriptOf)) && !ss.slice(0, i).some((p) => installsTrivy(p) && (p.if === undefined || p.if === s.if)))
        out.push(`${id}: step ${i + 1} (${s.name ?? 'unnamed'}) runs trivy through a shared script and no install-trivy step precedes it`);
    });
  }
  return out;
}
/** Every infra/ci script file a workflow text calls, transitively. */
const discovered = (w: Workflow, scriptOf = realScript): string[] =>
  [...new Set(Object.values(w.jobs ?? {}).flatMap((j) => steps(j).flatMap((s) => calls(s.run ?? '', scriptOf).map((c) => c.file))))].sort();

const parsed = (t: string) => parse(t) as Workflow;
const files = readdirSync(wfPath('')).filter((n) => /\.ya?ml$/.test(n));
const fx = (jobs: string) => parsed(`on: push\njobs:\n${jobs}`);
const FX_SCRIPT = (f: string) => (f === 'x.sh' ? 'case "$1" in\n  scan)\n    trivy image "$2"\n    ;;\n  lint)\n    echo ok\n    ;;\nesac\n' : f === 'wrap.sh' ? 'bash infra/ci/x.sh scan "$1"\n' : undefined);
const job = (name: string, body: string) => `  ${name}:\n    runs-on: ubuntu-latest\n    steps:\n${body}`;

describe('A2 / S7: scripts are discovered from every workflow, not listed', () => {
  it('the real workflows call the scripts the setup checks were written for (control: discovery sees image.sh and install-trivy.sh in more than one workflow)  [red if: discovery stops at one workflow]', () => {
    const per = files.map((f) => discovered(parsed(readFileSync(wfPath(f), 'utf8'))));
    expect(per.filter((d) => d.includes('image.sh')).length).toBeGreaterThanOrEqual(2);
    expect(per.filter((d) => d.includes('install-trivy.sh')).length).toBeGreaterThanOrEqual(2);
  });
  it('a script called only through another script is found  [red if: nested calls are not followed]', () => {
    const w = fx(job('a', '      - run: bash infra/ci/wrap.sh img\n'));
    expect(discovered(w, FX_SCRIPT)).toEqual(['wrap.sh', 'x.sh']);
  });
  it('a new script called from two jobs with different setup is flagged for the job without it, in a fixture workflow  [red if: only image.sh is compared]', () => {
    const w = fx(
      job('with', '      - run: bash infra/ci/install-trivy.sh\n      - run: bash infra/ci/x.sh scan img\n') +
      job('without', '      - run: bash infra/ci/x.sh scan img\n') +
      job('nested', '      - run: bash infra/ci/wrap.sh img\n'));
    const v = trivyViolations(w, FX_SCRIPT);
    expect(v.map((x) => x.split(':')[0]).sort()).toEqual(['nested', 'without']);
  });
});

describe('A2: a script mode that runs trivy has an install before it, in every workflow', () => {
  it('control (positive): install before the call passes; a mode that does not run trivy needs none', () => {
    expect(trivyViolations(fx(job('a', '      - run: bash infra/ci/install-trivy.sh\n      - run: bash infra/ci/x.sh scan img\n')), FX_SCRIPT)).toEqual([]);
    expect(trivyViolations(fx(job('a', '      - run: bash infra/ci/x.sh lint\n')), FX_SCRIPT)).toEqual([]);
  });
  it('control (negative): an install after the call, or one behind a narrower `if:`, does not count  [red if: order or the gate is ignored]', () => {
    expect(trivyViolations(fx(job('a', '      - run: bash infra/ci/x.sh scan img\n      - run: bash infra/ci/install-trivy.sh\n')), FX_SCRIPT)).toHaveLength(1);
    expect(trivyViolations(fx(job('a', "      - if: needs.c.outputs.i == 'true'\n        run: bash infra/ci/install-trivy.sh\n      - run: bash infra/ci/x.sh scan img\n")), FX_SCRIPT)).toHaveLength(1);
  });
  it('the real scripts: image.sh scan runs trivy, check/build/sbom as scanned here do not need it (read from the script)  [red if: the need is hand-written]', () => {
    const src = realScript('image.sh')!;
    expect(runsTrivy(arm(src, 'scan'))).toBe(true);
    expect(runsTrivy(arm(src, 'check'))).toBe(false);
    expect(runsTrivy(arm(src, 'build'))).toBe(false);
  });
  for (const f of files)
    it(`${f}: every step that runs trivy through a shared script has an earlier install-trivy step  [red if: a job calls image.sh scan without installing Trivy]`, () => {
      expect(trivyViolations(parsed(readFileSync(wfPath(f), 'utf8')))).toEqual([]);
    });
  it('mutant: build.yml with the install-trivy step removed from any job is flagged, by job  [red if: the check does not read build.yml]', () => {
    const w = parsed(readFileSync(wfPath('build.yml'), 'utf8'));
    let flagged = 0;
    for (const [id, j] of Object.entries(w.jobs)) {
      const i = steps(j).findIndex(installsTrivy);
      if (i < 0) continue;
      const m = parsed(readFileSync(wfPath('build.yml'), 'utf8'));
      m.jobs[id]!.steps!.splice(i, 1);
      if (trivyViolations(m).some((v) => v.startsWith(`${id}:`))) flagged += 1;
    }
    expect(flagged).toBeGreaterThanOrEqual(3);
  });
  it('mutant: ci.yml with the install-trivy step removed from the image job is flagged  [red if: the check does not read ci.yml]', () => {
    const m = parsed(readFileSync(wfPath('ci.yml'), 'utf8'));
    const j = m.jobs.image!;
    j.steps!.splice(steps(j).findIndex(installsTrivy), 1);
    expect(trivyViolations(m).some((v) => v.startsWith('image:'))).toBe(true);
  });
});
