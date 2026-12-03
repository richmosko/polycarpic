// POLY-186 condition 5 (seceng, process/cairn/reviews/POLY-186/security-read.md): pins on how build.yml hands the sign-in route count
// to the privileged `build` job, each shown red on a mutant of the parsed workflow; plus the fail-at-the-source behaviour of the
// count step in both workflows. Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/route-count-pins.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { steps, wfPath, wfText, type Workflow } from './helpers.ts';

const load = (): Workflow => parse(wfText('build.yml')) as Workflow;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Pins: build's check reads the count from needs.release-lint.outputs.<name> only; that output is declared from the count step; release-lint stays contents: read. */
function pinViolations(w: Workflow): string[] {
  const out: string[] = [];
  const lint = w.jobs['release-lint'];
  const build = w.jobs.build;
  if (!lint || !build) return ['release-lint or build is missing'];
  if (JSON.stringify(lint.permissions) !== JSON.stringify({ contents: 'read' })) out.push(`release-lint permissions are ${JSON.stringify(lint.permissions)}, want {contents: read}`);
  const needs = Array.isArray(build.needs) ? build.needs : [build.needs];
  if (!needs.includes('release-lint')) out.push('build does not need release-lint');
  const check = steps(build).filter((s) => /infra\/ci\/image\.sh\s+check\b/.test(s.run ?? ''));
  if (check.length !== 1) out.push(`build has ${check.length} image.sh check steps, want 1`);
  const ref = /^\$\{\{\s*needs\.release-lint\.outputs\.([\w-]+)\s*\}\}$/.exec(String(check[0]?.env?.EXPECTED_ROUTES ?? ''));
  if (!ref) out.push(`build's EXPECTED_ROUTES is '${String(check[0]?.env?.EXPECTED_ROUTES)}', not needs.release-lint.outputs.<name>`);
  else {
    const decl = /^\$\{\{\s*steps\.([\w-]+)\.outputs\.[\w-]+\s*\}\}$/.exec(String(lint.outputs?.[ref[1]!] ?? ''));
    if (!decl) out.push(`release-lint declares no output '${ref[1]}' from a step`);
    else if (!steps(lint).some((s) => s.id === decl[1] && /infra\/ci\/auth-route-count\.mjs/.test(s.run ?? ''))) out.push(`step '${decl[1]}' of release-lint does not run auth-route-count.mjs`);
  }
  for (const [k, s] of Object.entries(build.env ?? {})) if (/ROUTES/.test(k) && !ref) out.push(`build-level env ${k}=${String(s)}`);
  return out;
}

describe('build.yml hands the route count to build only through release-lint (POLY-186 cond. 5)', () => {
  it('the real build.yml passes every pin', () => expect(pinViolations(load())).toEqual([]));
  it('mutant: the release-lint output is dropped  [red if: build can read a count nothing declares]', () => {
    const w = clone(load());
    delete w.jobs['release-lint']!.outputs;
    expect(pinViolations(w)).not.toEqual([]);
  });
  it('mutant: the env entry is a literal number  [red if: a number is kept in the workflow]', () => {
    const w = clone(load());
    steps(w.jobs.build!).find((s) => /image\.sh check/.test(s.run ?? ''))!.env!.EXPECTED_ROUTES = '54';
    expect(pinViolations(w)).not.toEqual([]);
  });
  it('mutant: the env entry is another job\'s output, not release-lint  [red if: any output is accepted]', () => {
    const w = clone(load());
    steps(w.jobs.build!).find((s) => /image\.sh check/.test(s.run ?? ''))!.env!.EXPECTED_ROUTES = '${{ needs.siblings.outputs.postgres }}';
    expect(pinViolations(w)).not.toEqual([]);
  });
  it('mutant: release-lint gains a write permission  [red if: release-lint may hold more than contents: read]', () => {
    const w = clone(load());
    w.jobs['release-lint']!.permissions = { contents: 'read', packages: 'write' };
    expect(pinViolations(w)).not.toEqual([]);
  });
  it('mutant: build stops needing release-lint', () => {
    const w = clone(load());
    w.jobs.build!.needs = ['siblings'];
    expect(pinViolations(w)).not.toEqual([]);
  });
  it('mutant: the output points at a step that does not compute the count', () => {
    const w = clone(load());
    w.jobs['release-lint']!.outputs = { auth_routes: '${{ steps.checkout.outputs.count }}' };
    expect(pinViolations(w)).not.toEqual([]);
  });
});

describe('the count step fails at the source (an `echo "$(failing)"` passes with an empty count)', () => {
  const stub = (script: string) => {
    const d = mkdtempSync(join(tmpdir(), 'poly186-node-'));
    writeFileSync(join(d, 'node'), `#!/bin/sh\n${script}\n`);
    chmodSync(join(d, 'node'), 0o755);
    return d;
  };
  const runStep = (body: string, nodeScript: string) => {
    const d = stub(nodeScript);
    const out = join(d, 'out');
    writeFileSync(out, '');
    const r = spawnSync('bash', ['-e', '-c', body], { encoding: 'utf8', env: { PATH: `${d}:${process.env.PATH ?? ''}`, GITHUB_OUTPUT: out } });
    return { code: r.status, out: readFileSync(out, 'utf8') };
  };
  const countSteps = readdirSync(wfPath('')).filter((n) => /\.ya?ml$/.test(n)).flatMap((f) =>
    Object.entries((parse(readFileSync(wfPath(f), 'utf8')) as Workflow).jobs).flatMap(([id, j]) =>
      steps(j).filter((s) => /infra\/ci\/auth-route-count\.mjs/.test(s.run ?? '')).map((s) => ({ at: `${f}:${id}`, run: s.run! }))));
  it('both workflows have a count step', () => expect(countSteps.map((c) => c.at).sort()).toEqual(['build.yml:release-lint', 'ci.yml:image']));
  for (const c of countSteps) {
    it(`${c.at}: a failing node fails the step and writes no count  [red if: the call sits inside an echo]`, () => {
      const r = runStep(c.run, 'echo boom >&2; exit 1');
      expect(r.code).not.toBe(0);
      expect(r.out).not.toMatch(/count=/);
    });
    it(`${c.at}: control: a working node writes count=<n>`, () => {
      const r = runStep(c.run, 'echo 54');
      expect(r.code).toBe(0);
      expect(r.out).toBe('count=54\n');
    });
  }
});
