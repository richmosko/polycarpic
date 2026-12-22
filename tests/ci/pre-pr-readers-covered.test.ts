// POLY-184 A3 (the lead's ruling after the first full local run): the reader selection is not narrowed (S10), but a selected tests/ci file is not run twice.
//   * When the plan already runs the whole tests/ci suite (a lint step whose command is `pnpm exec vitest run -c tests/ci/vitest.config.ts`, no file arguments)
//     and that step runs for the change keys, pre-pr's reader step runs none of the tests/ci files and prints one line saying which step covers them.
//   * When that suite step is not in the plan for these keys (its `if:` is false), the reader step runs the selected tests/ci files itself.
// Stub pnpm (exit 0, records its arguments); no container, no network. Runs alone:
//   pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/pre-pr-readers-covered.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ROOT } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const SUITE = 'CI scripts and workflow-structure suite';

function setup() {
  const d = mkdtempSync(join(tmpdir(), 'poly184-cov-'));
  const git = (...a: string[]) => spawnSync('git', a, { cwd: d, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'qa');
  mkdirSync(join(d, 'tests', 'ci'), { recursive: true });
  mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
  writeFileSync(join(d, 'tests', 'ci', 'f1-direct.test.ts'), "import { readFileSync } from 'node:fs';\nconst x = readFileSync('.github/workflows/build.yml', 'utf8');\n");
  const step = (name: string, run: string, extra: Record<string, unknown> = {}) => ({ name, run, ...extra });
  writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify({
    on: ['push'],
    jobs: {
      lint: { steps: [step(SUITE, 'pnpm exec vitest run -c tests/ci/vitest.config.ts', { if: "needs.changes.outputs.ci == 'true'" })] },
      cairn: { steps: [step('x', 'true')] },
      guard: { steps: [step('x', 'true')] },
    },
  }));
  git('add', '-A'); git('commit', '-qm', 'x');
  const bin = mkdtempSync(join(tmpdir(), 'poly184-covbin-'));
  const calls = join(bin, 'calls');
  writeFileSync(calls, '');
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\necho "$*" >> "${calls}"\nexit 0\n`);
  chmodSync(join(bin, 'pnpm'), 0o755);
  return { d, bin, calls };
}
function run(keys: string) {
  const s = setup();
  const r = spawnSync('node', [SCRIPT, '--repo', s.d, '--workflow', join(s.d, '.github', 'workflows', 'ci.yml'), '--keys', keys, '--cairn-run', 'false', '--changed', '.github/workflows/build.yml'],
    { cwd: s.d, encoding: 'utf8', env: { PATH: `${s.bin}:${process.env.PATH ?? ''}`, HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), 'poly184-covx-')) } });
  return { out: r.stdout ?? '', err: r.stderr ?? '', pnpm: readFileSync(s.calls, 'utf8').split('\n').filter(Boolean) };
}
const readerRuns = (pnpm: string[]) => pnpm.filter((c) => /vitest run .*tests\/ci\/f1-direct\.test\.ts/.test(c));

describe('A3: a selected tests/ci file is not run twice', () => {
  it('the whole-suite step is in the plan: the reader step runs no file and one line names the covering step  [red if: the file runs again after the suite]', () => {
    const r = run('ci');
    expect(r.out, r.err).toContain(`covered by the step "${SUITE}" (lint)`);
    expect(r.out).toContain('tests/ci/f1-direct.test.ts'); // still listed as selected (the selection is not narrowed)
    expect(r.out).not.toMatch(/readers: Tests that read a changed file/);
    expect(readerRuns(r.pnpm)).toEqual([]);
  });
  it('the whole-suite step is not in the plan for these keys: the reader step runs the selected file itself  [red if: a selected tests/ci file runs nowhere]', () => {
    const r = run('node');
    expect(r.out).not.toContain('covered by the step');
    expect(r.out, r.err).toMatch(/ok\s+readers: Tests that read a changed file/);
    expect(readerRuns(r.pnpm)).toHaveLength(1);
    expect(r.pnpm.some((c) => /tests\/ci\/vitest\.config\.ts\s*$/.test(c))).toBe(false); // the whole suite did not run either
  });
});
