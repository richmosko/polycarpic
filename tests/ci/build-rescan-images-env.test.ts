// POLY-187 row 7: the app image no longer carries /app/infra, so the weekly release rescan (build.yml, release-scan) must read the frozen sibling digests from the release
// bundle, `/release/infra/release/images.env`, which every published image holds. That step runs only on `main` (a schedule), so no dispatch on a branch can run it; this test
// pins the path the step reads to the path tests/infra/image/release-bundle.test.ts reads out of a locally built image. Runs alone:
//   pnpm exec vitest run --config tests/ci/vitest.config.ts tests/ci/build-rescan-images-env.test.ts --exclude '.claude/**'
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers.ts';

const BUILD = readFileSync(join(ROOT, '.github', 'workflows', 'build.yml'), 'utf8');
const BUNDLE_TEST = readFileSync(join(ROOT, 'tests', 'infra', 'image', 'release-bundle.test.ts'), 'utf8');
const PATH_READ = '/release/infra/release/images.env';

describe('the release rescan reads images.env from the release bundle', () => {
  it('every docker cp of images.env in build.yml names the bundle path, never /app/infra  [red if: the step reads /app/infra again]', () => {
    const cps = BUILD.split('\n').filter((l) => /docker cp\b.*images\.env/.test(l));
    expect(cps.length, 'the rescan step copies images.env out of the image').toBeGreaterThan(0);
    for (const l of cps) {
      expect(l).toContain(`:${PATH_READ}`);
      expect(l).not.toContain('/app/infra');
    }
  });
  it('the same path is read out of a locally built image by the image job  [red if: the bundle test stops reading it]', () => {
    expect(BUNDLE_TEST).toContain(`\${cid}:${PATH_READ}`);
  });
});
