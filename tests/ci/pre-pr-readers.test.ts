// POLY-184 A3 with seceng's S9 and S10: pre-pr also runs the tests that read a changed file by name (the POLY-100 pin test read build.yml as text and its
// defect reached the PR because pre-pr never ran it). Contract (devops builds to it; a change of it is a ruling change):
//   node infra/ci/pre-pr.mjs --readers --repo <dir> --changed <csv of repo-relative paths>
//     prints one line per selected test file, repo-relative, sorted, nothing else on stdout; exit 0. A test file is a `*.test.ts|mjs|js` under <dir>/tests.
//     A test is selected when
//       (by name)  its text holds a changed path, or that path's file name, as the whole content of a quoted literal ('...', "...", `...`), or a literal that ends in `/` plus either (so 'not-build.yml.bak' is not a read of build.yml); or
//       (dynamic)  it is a dynamic reader -- it calls readdirSync, globSync or glob, or a read call (readFileSync, existsSync, statSync, readFile) whose
//                  argument list holds a `+` or a `${` -- AND a changed path is under infra/, .github/ or is Dockerfile (fail closed, S10).
//     Not selected: a test that names none of the changed files and is not a dynamic reader on such a change.
//   In a run (no --readers), the selected tests are run by name in the clean checkout as one step, and the output carries the line `pre-pr: reader tests: <n>`
//   followed by the paths (or `pre-pr: reader tests: none`). `--changed` replaces the diff against origin/main in a run, as `--keys` replaces the computed keys.
//   S9: nothing in CI consumes the selector; CI's job filters stay in changes.mjs.
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/pre-pr-readers.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ROOT, wfText } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp' };

function fixtureRepo(): string {
  const d = mkdtempSync(join(tmpdir(), 'poly184-a3-'));
  const git = (...a: string[]) => spawnSync('git', a, { cwd: d, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'qa');
  mkdirSync(join(d, 'tests', 'ci'), { recursive: true });
  mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
  const t = (n: string, body: string) => writeFileSync(join(d, 'tests', 'ci', n), `import { readFileSync, readdirSync, existsSync } from 'node:fs';\n${body}\n`);
  t('f1-direct.test.ts', "const x = readFileSync('.github/workflows/build.yml', 'utf8');");
  t('f2-basename.test.ts', "const w = wf('build.yml');");
  t('f3-readdir.test.ts', "const all = readdirSync(dir);");
  t('f4-concat.test.ts', "const stem = 'bu' + 'ild'; const x = readFileSync(join(R, '.github', 'workflows', stem + '.yml'), 'utf8');");
  t('f4b-template.test.ts', "const x = readFileSync(`${R}/.github/workflows/${stem}.yml`, 'utf8');");
  t('f5-unrelated.test.ts', "const p = readFileSync('package.json', 'utf8');");
  t('f6-comment-only.test.ts', "// the build.yml file is described here but never read\nconst p = readFileSync('package.json', 'utf8');");
  t('f7-substring.test.ts', "const p = readFileSync('not-build.yml.bak', 'utf8');");
  writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify({ on: ['push'], jobs: { lint: { steps: [{ name: 'x', run: 'true' }] }, cairn: { steps: [{ name: 'x', run: 'true' }] }, guard: { steps: [{ name: 'x', run: 'true' }] } } }));
  git('add', '-A'); git('commit', '-qm', 'x');
  return d;
}
const repo = fixtureRepo();
const readers = (changed: string[]) => {
  const r = spawnSync('node', [SCRIPT, '--readers', '--repo', repo, '--changed', changed.join(',')], { cwd: repo, encoding: 'utf8', env });
  return { code: r.status, err: r.stderr, files: r.stdout.split('\n').filter(Boolean) };
};
const T = (n: string) => `tests/ci/${n}`;

describe('A3 the selector, on fixture tests (S10)', () => {
  it('a change to .github/workflows/build.yml selects the direct, basename, readdir, concatenation and template readers, sorted, and not the others  [red if: the selector does not exist, or misses a reader form]', () => {
    const r = readers(['.github/workflows/build.yml']);
    expect(r.code, r.err).toBe(0);
    expect(r.files).toEqual(['f1-direct', 'f2-basename', 'f3-readdir', 'f4-concat', 'f4b-template'].map((n) => T(`${n}.test.ts`)));
  });
  it('a change to a file under infra/ that no test names selects exactly the dynamic readers (fail closed)  [red if: a dynamic reader is skipped because its target cannot be read from the text]', () => {
    const r = readers(['infra/ci/brand-new.sh']);
    expect(r.code, r.err).toBe(0);
    expect(r.files).toEqual(['f3-readdir', 'f4-concat', 'f4b-template'].map((n) => T(`${n}.test.ts`)));
  });
  it('a change to Dockerfile counts as the dynamic readers\' trigger too', () => {
    expect(readers(['Dockerfile']).files).toEqual(['f3-readdir', 'f4-concat', 'f4b-template'].map((n) => T(`${n}.test.ts`)));
  });
  it('a change outside those trees that no test names selects nothing  [red if: the selector is widened to every test]', () => {
    expect(readers(['docs/PRD/index.html']).files).toEqual([]);
  });
  it('a change to a file only a comment or a longer literal mentions selects neither  [red if: a substring or a comment counts as a read]', () => {
    const r = readers(['not-here/build.yml.bak2']);
    expect(r.files).toEqual([]);
    expect(readers(['package.json']).files).toEqual([T('f5-unrelated.test.ts'), T('f6-comment-only.test.ts')]);
  });
  it('an empty changed list selects nothing and exits 0', () => {
    const r = readers([]);
    expect(r.code, r.err).toBe(0);
    expect(r.files).toEqual([]);
  });
});

describe('A3 on this repository', () => {
  const real = (changed: string[]) => {
    const r = spawnSync('node', [SCRIPT, '--readers', '--repo', ROOT, '--changed', changed.join(',')], { cwd: ROOT, encoding: 'utf8', env });
    return { code: r.status, err: r.stderr, files: r.stdout.split('\n').filter(Boolean) };
  };
  it('a change to build.yml selects the build-workflow pin test and the shared-script setup test  [red if: the POLY-100 miss can happen again]', () => {
    const r = real(['.github/workflows/build.yml']);
    expect(r.code, r.err).toBe(0);
    for (const f of ['tests/ci/build-workflow.test.ts', 'tests/ci/shared-script-setup.test.ts']) expect(r.files, f).toContain(f);
  });
  it('a change to infra/ci/image.sh selects the POLY-186 setup test, which names it as ci(\'image.sh\')', () => {
    expect(real(['infra/ci/image.sh']).files).toContain('tests/ci/shared-script-setup.test.ts');
  });
});

describe('A3 in a run, and S9', () => {
  it('a run with --changed names the reader tests in its output  [red if: the step is not part of the run]', () => {
    const r = spawnSync('node', [SCRIPT, '--repo', repo, '--workflow', join(repo, '.github', 'workflows', 'ci.yml'), '--keys', 'node', '--cairn-run', 'false', '--no-install', '--changed', '.github/workflows/build.yml'], { cwd: repo, encoding: 'utf8', env });
    expect(r.stdout).toMatch(/pre-pr: reader tests: 5/);
    expect(r.stdout).toContain(T('f1-direct.test.ts'));
  });
  it('a run with nothing selected says `none`', () => {
    const r = spawnSync('node', [SCRIPT, '--repo', repo, '--workflow', join(repo, '.github', 'workflows', 'ci.yml'), '--keys', 'node', '--cairn-run', 'false', '--no-install', '--changed', 'docs/x.html'], { cwd: repo, encoding: 'utf8', env });
    expect(r.stdout).toMatch(/pre-pr: reader tests: none/);
  });
  it('S9: no workflow step consumes the selector  [red if: CI starts to narrow its own tests with it]', () => {
    for (const f of ['ci.yml', 'build.yml', 'release.yml']) expect(wfText(f), f).not.toMatch(/--readers/);
    expect(readFileSync(join(ROOT, 'infra', 'ci', 'changes.mjs'), 'utf8')).not.toMatch(/readers/);
  });
});
