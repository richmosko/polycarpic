// POLY-184 A6: tests/db/web-server-limits.test.ts fails by name when apps/web/build is missing, before it reads the build directory itself (its S6 measurement
// lists apps/web/build/client/_app/immutable). startWeb() already calls requireBuild(); the file must call it too, in a beforeAll, so no path reads the build first.
// Source pins with controls (no database, no build needed). Runs alone:
//   pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/web-build-guard.test.ts --exclude '.claude/**'
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers.ts';

const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const limits = read('tests/db/web-server-limits.test.ts');
const helper = read('tests/db/helpers/web-server.ts');

/** The file imports requireBuild and calls it in a beforeAll that precedes the first read of the build tree. */
function guardFaults(src: string): string[] {
  const out: string[] = [];
  if (!/import\s*\{[^}]*\brequireBuild\b[^}]*\}\s*from\s*'\.\/helpers\/web-server'/.test(src)) out.push('requireBuild is not imported from ./helpers/web-server');
  const guard = /beforeAll\(\s*\(\)\s*=>\s*(?:\{\s*)?requireBuild\(\)/.exec(src);
  if (!guard) out.push('no beforeAll(() => requireBuild())');
  const first = src.indexOf('describe(');
  const hit = /apps\/web\/build|\bBUILD\b/.exec(src.slice(first));
  if (guard && hit && guard.index > first + hit.index) out.push('the guard comes after the first read of the build tree');
  return out;
}
describe('web-server-limits.test.ts guards the build by name (A6)', () => {
  it('requireBuild is called in a beforeAll  [red if: the S6 measurement reads the build directory with no guard of its own]', () => expect(guardFaults(limits)).toEqual([]));
  it('control: a file without the beforeAll is seen', () => expect(guardFaults(limits.replace(/beforeAll\([^\n]*\n/, '')).length).toBeGreaterThan(0));
  it('control: a file without the import is seen', () => expect(guardFaults(limits.replace(/requireBuild,? ?/g, '')).length).toBeGreaterThan(0));
});
describe('the helper names the missing build and the command (holds today)', () => {
  it('requireBuild throws a message with `pnpm --filter @poly/web build`, and startWeb calls it before it spawns  [red if: either is dropped]', () => {
    expect(helper).toMatch(/function requireBuild[\s\S]*?throw new Error\([^)]*pnpm --filter @poly\/web build/);
    const start = helper.indexOf('export async function startWeb');
    expect(start).toBeGreaterThan(-1);
    const body = helper.slice(start);
    expect(body.indexOf('requireBuild()')).toBeGreaterThan(-1);
    expect(body.indexOf('requireBuild()')).toBeLessThan(body.indexOf('spawn('));
  });
  it('control: a helper whose startWeb has no requireBuild is seen by the same predicate', () => {
    const m = helper.replace('requireBuild();', '');
    expect(m.slice(m.indexOf('export async function startWeb')).indexOf('requireBuild()')).toBe(-1);
  });
});
