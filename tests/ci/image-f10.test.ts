// POLY-143 F10, the image check's own search, run for real against a fake /app tree (no Docker): the container script in infra/ci/image.sh
// (the `sh -c '...'` block that ends "image check: e2e seam in the image") is cut out of the file and run with /app pointed at a temp tree.
// CI's first full run failed because that search scans all of /app for the header name, and /app/infra/ci/image.sh ships in the image and
// spelled the name out, so the check matched its own script. Local runs had used a tree with no infra/. Ruled fix (seceng agreed): the name
// is written split in image.sh so its own bytes do not match; no path exclusion. Titles end [red if: ...].
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'image.sh');
const IMAGE_SH = readFileSync(SCRIPT, 'utf8');
// The header name, assembled here so this test file does not hold it contiguous either.
const HEADER = ['x-e2e', 'client', 'address'].join('-');

/** The container script of the F10 check, as the text a shell receives inside the single quotes. */
function f10Script(): string {
  const end = IMAGE_SH.indexOf(`' || { echo "image check: e2e seam in the image"`);
  const at = IMAGE_SH.lastIndexOf('AUTH_ROUTES', end);
  const open = IMAGE_SH.lastIndexOf("-c '\n", at);
  if (end < 0 || at < 0 || open < 0) throw new Error('the F10 container script was not found in infra/ci/image.sh (the block that ends "e2e seam in the image")');
  return IMAGE_SH.slice(open + 5, end);
}

/** A fake /app that satisfies the script's two controls (a file it must see, the web bundle's marker) and holds nothing of the seam. */
function fakeApp(): string {
  const root = mkdtempSync(join(tmpdir(), 'poly143-f10-'));
  const put = (rel: string, body: string) => { const p = join(root, 'app', rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body); return p; };
  put('packages/auth/routes.js', 'export const AUTH_ROUTES = [];\n');
  put('apps/web/build/server/index.js', "const v = 'x-sveltekit-version';\n");
  return root;
}

/** Runs the F10 container script with /app mapped to <root>/app. */
function runCheck(root: string) {
  // `/app` as a whole path word only: `/apps` and `/app/apps` keep their second segment.
  const body = f10Script().replace(/\/app(?=[\s/'"]|$)/g, () => join(root, 'app'));
  const r = spawnSync('sh', ['-c', body], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } });
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

describe('F10 the header search does not match the script that carries it', () => {
  it('image.sh holds no contiguous header name, in code, comments or messages  [red if: the name is written out in image.sh, so the image check matches /app/infra/ci/image.sh]', () => {
    expect(IMAGE_SH.includes(HEADER), 'infra/ci/image.sh spells the header name out').toBe(false);
    expect(IMAGE_SH.toLowerCase().includes(HEADER), 'a case variant').toBe(false);
  });
  it('the F10 block is found, and it still greps the header over all of /app (not a directory exclusion)  [red if: the search is narrowed to dodge its own script]', () => {
    const body = f10Script();
    const hdrLine = body.split('\n').find((l) => /\bhdr=/.test(l)) ?? '';
    expect(hdrLine, 'a hdr= line').not.toBe('');
    expect(hdrLine).toMatch(/grep -rIl/);
    expect(hdrLine).toMatch(/\s\/app\s/);
    expect(body, 'no path exclusion for the script').not.toMatch(/--exclude|--exclude-dir|-not -path|! -path|infra\/ci\/image\.sh/);
  });
  it('a fake tree that holds nothing of the seam passes the check clean  [control: the fake tree and the controls are sound, so the cases below prove something]', () => {
    const r = runCheck(fakeApp());
    expect(r.code, r.out).toBe(0);
  });
  it('a fake tree WITH infra/ci/image.sh (the real file, as the image ships it) passes clean  [red if: the check matches its own script, as CI run 47193564807 did]', () => {
    const root = fakeApp();
    const dest = join(root, 'app', 'infra', 'ci', 'image.sh');
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(SCRIPT, dest);
    const r = runCheck(root);
    expect(r.code, r.out).toBe(0);
    expect(r.out).not.toContain('image.sh');
  });
  it('the positive case: a file holding the full header name is still found, under /app/apps and elsewhere under /app  [red if: a mis-split blinds the search, so a real leak passes]', () => {
    for (const rel of ['apps/web/build/server/chunks/leak.js', 'apps/web/build/client/leak.js', 'lib/elsewhere.txt', 'infra/ci/other-script.sh']) {
      const root = fakeApp();
      const leak = join(root, 'app', rel);
      mkdirSync(dirname(leak), { recursive: true });
      writeFileSync(leak, `const h = '${HEADER}';\n`);
      const r = runCheck(root);
      expect(r.code, `${rel}: ${r.out}`).toBe(1);
      expect(r.out, rel).toMatch(/header is named in/);
      expect(r.out, rel).toContain(rel);
    }
  });
  it('the positive case also holds when the real script sits beside the leak: only the leak is named  [red if: the script is excluded by name and the leak hides behind the exclusion, or both are named]', () => {
    const root = fakeApp();
    const dest = join(root, 'app', 'infra', 'ci', 'image.sh');
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(SCRIPT, dest);
    const leak = join(root, 'app', 'apps', 'web', 'build', 'server', 'leak.js');
    writeFileSync(leak, `${HEADER}\n`);
    const r = runCheck(root);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain('leak.js');
    expect(r.out).not.toContain('image.sh');
  });
});
