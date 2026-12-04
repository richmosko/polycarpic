// POLY-184 A5 (seceng: widens C-11 / C-44 lint coverage; no security rule turned off for the new directories, a file-level disable names the rule and the reason):
//   * `pnpm lint` passes tests/ci and tests/db to eslint;
//   * eslint does not ignore them: --print-config on a file of each succeeds and shows no-eval and no-implied-eval at error severity;
//   * every eslint-disable comment in those directories names a rule and carries a reason after ` -- `.
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/lint-scope.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers.ts';

const lintScript = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts.lint ?? '';
/** The directories the script hands to eslint. */
const eslintArgs = (s: string): string[] => (/\beslint\s+([^&|;]+)/.exec(s)?.[1] ?? '').trim().split(/\s+/).filter((a) => !a.startsWith('-') && !/^\d+$/.test(a));

describe('A5 pnpm lint covers tests/ci and tests/db', () => {
  it('the lint script names both directories  [red if: either is left out of the eslint arguments]', () => {
    const a = eslintArgs(lintScript);
    expect(a).toContain('tests/ci');
    expect(a).toContain('tests/db');
  });
  it('control: the parser reads the existing arguments (packages, apps)  [red if: the parser reads nothing, so the test above could not fail]', () => {
    expect(eslintArgs(lintScript)).toEqual(expect.arrayContaining(['packages', 'apps']));
    expect(eslintArgs('x && eslint a b --max-warnings 0 && y')).toEqual(['a', 'b']);
  });
  for (const f of ['tests/ci/helpers.ts', 'tests/db/helpers/pg.ts', 'tests/ci/pins.test.ts', 'tests/db/connection.test.ts'])
    it(`${f}: eslint does not ignore it, and no-eval and no-implied-eval are errors for it  [red if: the directory has no config, or a rule is off]`, () => {
      const r = spawnSync('pnpm', ['exec', 'eslint', '--print-config', f], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      expect(r.status, r.stderr.slice(0, 300)).toBe(0);
      const rules = (JSON.parse(r.stdout) as { rules: Record<string, unknown[]> }).rules;
      for (const k of ['no-eval', 'no-implied-eval']) expect(rules[k]?.[0], `${f}: ${k}`).toBeOneOf([2, 'error']);
    });
});

describe('A5 a disable comment in the new directories names its rule and its reason', () => {
  const comments = (text: string) => text.split('\n').filter((l) => /^\s*(\/\/|\/\*)\s*eslint-disable/.test(l));
  const faults = (text: string) => comments(text).filter((l) => !/eslint-disable(?:-next-line|-line)?\s+[\w@/-]+(?:,\s*[\w@/-]+)*\s+--\s+\S/.test(l));
  it('control: a bare disable, a rule with no reason, and a rule with a reason', () => {
    expect(faults('// eslint-disable-next-line')).toHaveLength(1);
    expect(faults('// eslint-disable-next-line no-eval')).toHaveLength(1);
    expect(faults('// eslint-disable-next-line no-eval -- the fixture is a string of code under test')).toHaveLength(0);
  });
  it('every disable comment under tests/ci and tests/db is complete (holds today)', () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() && e.name !== 'node_modules' ? walk(join(d, e.name)) : /\.(ts|mjs|js)$/.test(e.name) ? [join(d, e.name)] : []));
    const bad = [...walk(join(ROOT, 'tests/ci')), ...walk(join(ROOT, 'tests/db'))].flatMap((f) => faults(readFileSync(f, 'utf8')).map((l) => `${f}: ${l.trim()}`));
    expect(bad).toEqual([]);
  });
});
