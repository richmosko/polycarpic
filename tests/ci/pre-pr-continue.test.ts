// POLY-143 item 1, the lead's rule: pre-pr runs every step it would run and reports every failure at the end, so one run finds what CI would find
// in several rounds. It exits non-zero when any step failed. Titles end [red if: ...].
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ROOT } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd, encoding: 'utf8' });

function repo(lint: { name: string; run: string }[], cairn: { name: string; run: string }[] = [{ name: 'Nothing', run: 'true' }]): string {
  const d = mkdtempSync(join(tmpdir(), 'poly143-cont-'));
  git(d, 'init', '-q'); git(d, 'config', 'user.email', 'a@b.c'); git(d, 'config', 'user.name', 'qa');
  mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
  writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify({
    on: ['push'],
    jobs: { lint: { steps: lint }, cairn: { steps: cairn }, guard: { steps: [{ name: 'Nothing', run: 'true' }] } },
  }));
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'x');
  return d;
}
const run = (d: string) => {
  if (!existsSync(SCRIPT)) throw new Error('infra/ci/pre-pr.mjs does not exist');
  const r = spawnSync('node', [SCRIPT, '--repo', d, '--workflow', join(d, '.github', 'workflows', 'ci.yml'), '--keys', 'node', '--cairn-run', 'false', '--no-install'],
    { cwd: d, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', XDG_CACHE_HOME: join(d, '.cache') } });
  return { code: r.status, text: `${r.stdout}\n${r.stderr}` };
};

describe('pre-pr reports every failure in one run', () => {
  it('two failing steps in one job are both reported, and the step after them still runs  [red if: a group stops at its first failure]', () => {
    const d = repo([
      { name: 'First bad', run: 'echo first-marker; exit 3' },
      { name: 'Second bad', run: 'echo second-marker; exit 4' },
      { name: 'Good after', run: 'echo after-marker' },
    ]);
    const r = run(d);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/FAILED[^\n]*First bad/);
    expect(r.text).toMatch(/FAILED[^\n]*Second bad/);
    expect(r.text).toMatch(/ok[^\n]*Good after/);
    expect(r.text).toContain('first-marker');
    expect(r.text).toContain('second-marker');
  });
  it('the detail printed under a failed step is that step\'s own output, not its neighbours\'  [red if: the steps of a job share one log tail]', () => {
    const d = repo([{ name: 'First bad', run: 'echo first-marker; exit 3' }, { name: 'Second bad', run: 'echo second-marker; exit 4' }]);
    const r = run(d);
    const detail = (name: string) => { const i = r.text.indexOf(`step FAILED: lint: ${name}`); const rest = r.text.slice(i); const j = rest.indexOf('\npre-pr: step FAILED', 5); return rest.slice(0, j < 0 ? undefined : j); };
    expect(detail('First bad')).toContain('first-marker');
    expect(detail('First bad')).not.toContain('second-marker');
    expect(detail('Second bad')).toContain('second-marker');
    expect(detail('Second bad')).not.toContain('first-marker');
  });
  it('failures in two jobs are both reported  [red if: the first failing group hides the other]', () => {
    const d = repo([{ name: 'Lint bad', run: 'exit 2' }], [{ name: 'Cairn bad', run: 'exit 5' }]);
    const r = run(d);
    expect(r.code).toBe(1);
    expect(r.text).toMatch(/FAILED[^\n]*Lint bad/);
    expect(r.text).toMatch(/FAILED[^\n]*Cairn bad/);
  });
  it('the summary at the end names every failed step and the exit code stays 1  [red if: only the last failure is listed, or a later green step resets the code]', () => {
    const d = repo([{ name: 'A bad', run: 'exit 1' }, { name: 'B bad', run: 'exit 1' }, { name: 'C good', run: 'true' }]);
    const r = run(d);
    expect(r.code).toBe(1);
    const tail = r.text.slice(r.text.lastIndexOf('pre-pr: 2 step'));
    expect(tail).toMatch(/A bad/);
    expect(tail).toMatch(/B bad/);
    expect(tail).not.toMatch(/C good/);
  });
  it('P10: a step sees no CI variable, even when the caller has CI=true  [red if: CI is set or inherited, so Linux-only suites throw instead of skipping on a Mac]', () => {
    const d = repo([{ name: 'Show CI', run: '[ -z "${CI+x}" ]' }]);
    const r = spawnSync('node', [SCRIPT, '--repo', d, '--workflow', join(d, '.github', 'workflows', 'ci.yml'), '--keys', 'node', '--cairn-run', 'false', '--no-install'],
      { cwd: d, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', CI: 'true' } });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(r.stdout).toMatch(/pre-pr: green/);
  });
  it('an all-green run still exits 0 and prints green  [red if: the continue-on-failure change breaks the passing path]', () => {
    const d = repo([{ name: 'Fine', run: 'true' }, { name: 'Also fine', run: 'true' }]);
    const r = run(d);
    expect(r.code).toBe(0);
    expect(r.text).toMatch(/pre-pr: green/);
  });
});
