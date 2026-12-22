// POLY-187 F11: every worktree on one machine builds the local tag polycarpic:ci, so another worktree's build between this run's build and its check would be the image
// checked. pre-pr reads the content id its own build step produced and runs the check on that id. Stub docker answers; no container, no network. Runs alone:
//   pnpm exec vitest run --config tests/ci/vitest.config.ts tests/ci/pre-pr-image-id.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const ID = `sha256:${'a'.repeat(64)}`;

/** Runs imageIdOf('polycarpic:ci') in a node child whose PATH holds a stub docker that prints `reply` and exits `code`. */
function idWith(reply: string, code: number): string {
  const bin = mkdtempSync(join(tmpdir(), 'poly187-f11-'));
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\nprintf '%s\\n' '${reply}'\nexit ${code}\n`);
  chmodSync(join(bin, 'docker'), 0o755);
  const r = spawnSync('node', ['--input-type=module', '-e', `import { imageIdOf } from ${JSON.stringify(SCRIPT)}; process.stdout.write(JSON.stringify(imageIdOf('polycarpic:ci')));`],
    { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp' } });
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout);
}

describe('F11: the image checked is the image this run built', () => {
  it('imageIdOf returns the content id a tag points at  [red if: the id is not read]', () => {
    expect(idWith(ID, 0)).toBe(ID);
  });
  it('imageIdOf returns an empty string for a failed inspect or an id that is not 64 hex  [red if: a bad reply is taken as an id]', () => {
    expect(idWith(ID, 1)).toBe('');
    expect(idWith('not-an-id', 0)).toBe('');
  });
  it('the check step runs on the built id, never on the tag  [red if: the tag is checked again]', () => {
    const src = readFileSync(SCRIPT, 'utf8');
    expect(src).toMatch(/r\.name === IMAGE_CHECK_STEP && builtImageId\) step = \{ \.\.\.r, run: r\.run\.split\('polycarpic:ci'\)\.join\(builtImageId\) \}/);
    expect(src).toMatch(/r\.name === IMAGE_BUILD_STEP && res\.ok\) builtImageId = imageIdOf\('polycarpic:ci'\)/);
  });
});
