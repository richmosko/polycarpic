// POLY-265 (criterion 4): the walk-app option in apps/web/tests/e2e/serve.ts prints the MFA secret line only for an argument on its own
// command line. CI and deploy set environment variables and never pass arguments to this entry point, so none of them can switch it on.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const FLAG = '--print-mfa-secret';

describe('walk-app MFA secret option (POLY-265)', () => {
  it('serve.ts reads the flag from its argument list, never from the environment [red if: the option is an env variable]', () => {
    const src = read('apps/web/tests/e2e/serve.ts');
    expect(src).toContain(`process.argv.includes('${FLAG}')`);
    const line = src.split('\n').find((l) => l.startsWith('if (process.argv'))!;
    expect(line).not.toMatch(/process\.env/);
  });
  it('no workflow, compose file, config or script passes the flag [red if: the Playwright command or CI sets it]', () => {
    const files = ['apps/web/playwright.config.ts', ...readdirSync(join(root, '.github/workflows')).map((f) => `.github/workflows/${f}`), 'apps/web/package.json', 'package.json'];
    for (const f of files) expect(read(f), f).not.toContain(FLAG);
  });
});
