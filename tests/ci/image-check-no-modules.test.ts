// POLY-186 criterion 1 (no container): the route-count read of `image.sh check` must succeed in a checkout with no node_modules,
// which is how build.yml's `build` job is set up. Red today with `Cannot find package`. Runs alone.
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, ci } from './helpers.ts';

const sh = readFileSync(ci('image.sh'), 'utf8');
/** The command substitution of `routes="$(...)"` as written in the script, run verbatim. */
const line = /^\s*routes="\$\((node[\s\S]*?)\)" \\$/m.exec(sh)?.[1];

describe('image.sh check route-count read with no node_modules (POLY-186)', () => {
  it('finds the read in the script  [red if: the read moves and this test is not updated]', () => {
    expect(line, 'routes="$(node ...)" line').toBeDefined();
  });
  it('prints a positive count in a tree with no node_modules  [red if: the read imports an installed package -> Cannot find package]', () => {
    const dir = mkdtempSync(join(tmpdir(), 'poly186-'));
    cpSync(join(ROOT, 'packages', 'auth', 'src'), join(dir, 'packages', 'auth', 'src'), { recursive: true });
    const r = spawnSync('bash', ['-c', `routes="$(${line})" && echo "$routes"`], { cwd: dir, encoding: 'utf8' });
    expect(r.stderr).not.toMatch(/Cannot find package/);
    expect(Number(r.stdout.trim())).toBeGreaterThan(0);
  });
});
