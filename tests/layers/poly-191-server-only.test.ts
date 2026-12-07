// POLY-191f (seceng D56): anything a browser may load imports `@poly/posting/checks` and never the package root. Each case goes through
// the real eslint config with planted source at a path; each refusal has the same import passing where it belongs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let eslint: ESLint;
beforeAll(() => { eslint = new ESLint({ cwd: root }); });
const SERVER_ONLY = /@poly\/posting is for server files only|not allowed in this package \(dynamic import or require\)/;
async function refusals(code: string, vpath: string): Promise<string[]> {
  const [res] = await eslint.lintText(code, { filePath: join(root, vpath) });
  expect(res!.messages.filter((m) => m.fatal).map((m) => m.message), vpath).toEqual([]);
  return res!.messages.filter((m) => ['no-restricted-imports', 'poly/no-banned-specifier'].includes(m.ruleId ?? '') && SERVER_ONLY.test(m.message)).map((m) => m.message);
}
const script = (from: string) => `<script lang="ts">\n  import { evaluate } from '${from}';\n  const f = evaluate;\n</script>\n\n<p>{typeof f}</p>\n`;
const module_ = (from: string) => `import { evaluate } from '${from}';\nexport const f = evaluate;\n`;
const dynamic = `export const f = () => import('@poly/posting');\n`;

describe('the package root is for server files', () => {
  it.each([
    ['a component', script('@poly/posting'), 'apps/web/src/lib/transactions/Planted.svelte'],
    ['a client module', module_('@poly/posting'), 'apps/web/src/lib/transactions/planted.ts'],
    ['a universal load', module_('@poly/posting'), 'apps/web/src/routes/transactions/+page.ts'],
    ['a dynamic import', dynamic, 'apps/web/src/lib/transactions/planted.ts'],
  ])('refused in %s  [red if: the serverOnly block is gone]', async (_n, code, vpath) => {
    expect((await refusals(code, vpath)).length).toBeGreaterThan(0);
  });
  it.each([
    ['a page server load', 'apps/web/src/routes/transactions/+page.server.ts'],
    ['a route handler', 'apps/web/src/routes/api/v1/entities/[id]/drafts/post/+server.ts'],
    ['a server library', 'apps/web/src/lib/server/planted.ts'],
  ])('allowed in %s', async (_n, vpath) => {
    expect(await refusals(module_('@poly/posting'), vpath)).toEqual([]);
  });
  it('the checks subpath is allowed in a component', async () => {
    expect(await refusals(script('@poly/posting/checks'), 'apps/web/src/lib/transactions/Planted.svelte')).toEqual([]);
  });
  it('and the checks module itself imports nothing, so it can reach no server code', () => {
    const source = readFileSync(join(root, 'packages', 'posting', 'src', 'checks.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(source.match(/\bimport\b|\bexport\b[^\n;]*\bfrom\b|\brequire\s*\(/g)).toBeNull();
  });
});
