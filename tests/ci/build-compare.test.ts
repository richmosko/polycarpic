// POLY-143 ruling F9 (item 2): infra/ci/build-compare.mjs, run in the db job as `node infra/ci/build-compare.mjs <treeA> <treeB>`, where A is a web
// build without POLY_E2E_CLIENT_ADDRESS_HEADER and B one with it at 1. Fixture trees below imitate the real layout (apps/web/build, read in this worktree).
// Contract: exit 0 and stdout containing `identical` when the trees match after normalising three per-build tokens; exit 1 otherwise, with stderr
// naming each differing path (one per line, relative to the tree) or the rule that failed. Any new kind of difference fails.
//   A the stamp: `version` in client/_app/version.json (digits, at least 10 of them); every exact occurrence in every file becomes @@BUILD_VERSION@@,
//     and the token must then appear in version.json. adapter-node.js's `_app/version.json` manifest entry carries values computed from that file's
//     bytes (`etag`, and the `br` size): inside that one entry only they become @@VERSION_ETAG@@ and @@VERSION_SIZE@@; other fields of the entry,
//     and every other entry, are compared as they are.
//   B the global: exactly one distinct `__sveltekit_[a-z0-9]{6}` value per build, occurring in server/chunks/instance.js; replaced everywhere by
//     @@SVELTEKIT_GLOBAL@@. Zero or two distinct values fail.
//   C the ids: `ROLLDOWN_FILE_URL_[A-Za-z0-9_-]{22}` values, in .map files only, numbered by first appearance (@@ROLLDOWN_<n>@@); the count and order
//     must match between builds; one in any other file fails.
//   Every file is compared after normalisation; .br and .gz files are decompressed first (a file that fails to decompress fails the step). The two
//   trees must list the same relative paths.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'build-compare.mjs');
const base = mkdtempSync(join(tmpdir(), 'poly143-bc-'));
let n = 0;

type Spec = { stamp: string; glob: string; ids: string[]; etag: string; brSize: number; versionJson?: string; extra?: Record<string, string | Buffer> };
const A: Spec = { stamp: '1796320603947', glob: '__sveltekit_16dd80i', ids: ['AAAAAAAAAAAAAAAAAAAAAA', 'BBBBBBBBBBBBBBBBBBBBBB', 'cccccccccccccccccccccc'], etag: 'lZqCkw3bCmZR9ZdGJy2iHlY1TOxwQmIFYsOz2crnIFw', brSize: 29 };
const B: Spec = { stamp: '1796320604555', glob: '__sveltekit_zx81q0a', ids: ['DDDDDDDDDDDDDDDDDDDDDD', 'EEEEEEEEEEEEEEEEEEEEEE', 'ffffffffffffffffffffff'], etag: 'mWqDlx4cDnA0S0eHKz3jImZ2UPyxRnJGZtP03dsoJGx', brSize: 31 };

/** The real layout, reduced: what each build token touches, and plain files that must match byte for byte. */
function tree(s: Spec, over: Record<string, string | Buffer | null> = {}): string {
  const root = join(base, `t${++n}`);
  const vj = s.versionJson ?? `{"version":"${s.stamp}"}`;
  const entry = (file: string, etag: string, br: number) => `[\\"/${file}\\",{\\"file\\":\\"${file}\\",\\"size\\":27,\\"etag\\":\\"${etag}\\",\\"gz\\":47,\\"br\\":${br}}]`;
  const files: Record<string, string | Buffer> = {
    'client/_app/version.json': vj,
    'client/_app/version.json.br': brotliCompressSync(Buffer.from(vj)),
    'client/_app/version.json.gz': gzipSync(Buffer.from(vj)),
    'client/x.js': 'export const x = 1;\n',
    'client/x.js.br': brotliCompressSync(Buffer.from('export const x = 1;\n')),
    'server/internal.js': `export const app = { version: "${s.stamp}", hooks: 1 };\n`,
    'server/chunks/instance.js': `globalThis.${s.glob} = {};\nexport const g = "${s.glob}";\n`,
    'server/chunks/AuthShell.js': 'export const a = 1;\n',
    'server/chunks/AuthShell.js.map': JSON.stringify({ version: 3, sourcesContent: s.ids.map((i) => `import "file:///ROLLDOWN_FILE_URL_${i}";`) }),
    'adapter-node.js': `const manifest = "[${entry('_app/version.json', s.etag, s.brSize)},${entry('theme.js', 's_PptuZiKiZ5xxxxxxxxxx', 100)}]";\n`,
    ...(s.extra ?? {}),
  };
  for (const [k, v] of Object.entries(over)) { if (v === null) delete files[k]; else files[k] = v; }
  for (const [k, v] of Object.entries(files)) { mkdirSync(dirname(join(root, k)), { recursive: true }); writeFileSync(join(root, k), v); }
  return root;
}
const compare = (a: string, b: string) => {
  if (!existsSync(SCRIPT)) throw new Error('infra/ci/build-compare.mjs does not exist');
  const r = spawnSync('node', [SCRIPT, a, b], { cwd: ROOT, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const failsWith = (r: ReturnType<typeof compare>, ...needles: string[]) => {
  expect(r.code, r.err).toBe(1);
  for (const x of needles) expect(r.err, x).toContain(x);
};
const entryOf = (s: Spec, etag: string, br: number, size = 27) => `const manifest = "[[\\"/_app/version.json\\",{\\"file\\":\\"_app/version.json\\",\\"size\\":${size},\\"etag\\":\\"${etag}\\",\\"gz\\":47,\\"br\\":${br}}],[\\"/theme.js\\",{\\"file\\":\\"theme.js\\",\\"size\\":291,\\"etag\\":\\"s_PptuZiKiZ5xxxxxxxxxx\\",\\"gz\\":100,\\"br\\":100}]]";\n`;

describe('build-compare.mjs, the positive case', () => {
  it('trees that differ only in the three tokens (stamp and its two derived values, the global, the ids) are identical  [red if: a token is not normalised]', () => {
    const r = compare(tree(A), tree(B));
    expect(r.code, r.err).toBe(0);
    expect(r.out).toMatch(/identical/i);
  });
  it('the same tree twice is identical  [red if: the comparison is not reflexive]', () => {
    const t = tree(A);
    expect(compare(t, t).code).toBe(0);
  });
});

describe('build-compare.mjs, a planted difference fails (each shown red)', () => {
  it('a planted define keyed on the variable (an extra literal in a server chunk of B) fails, naming the file  [red if: files that carry a token are skipped]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/chunks/AuthShell.js': 'export const a = 1;\nexport const e2e = "198.18.0.1";\n' })), 'server/chunks/AuthShell.js');
  });
  it('a second, non-stamp difference in a file that carries the stamp (server/internal.js) fails even though its stamp is normalised  [red if: a file with a token is only compared after its token is removed from the whole line]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/internal.js': `export const app = { version: "${B.stamp}", hooks: 2 };\n` })), 'server/internal.js');
  });
  it('a stamp-shaped number that is not the build stamp is not replaced  [red if: any run of digits is replaced, not the counted exact value]', () => {
    failsWith(compare(tree(A, { 'client/x.js': 'export const x = 1796320603000;\n' }), tree(B, { 'client/x.js': 'export const x = 1796320604000;\n' })), 'client/x.js');
  });
  it('a path present in one tree only fails, in either direction  [red if: unmatched paths are ignored]', () => {
    failsWith(compare(tree(A), tree(B, { 'client/extra.js': 'x' })), 'client/extra.js');
    failsWith(compare(tree(A, { 'client/extra.js': 'x' }), tree(B)), 'client/extra.js');
  });
  it('a plain file that differs fails  [red if: any difference is tolerated]', () => {
    failsWith(compare(tree(A), tree(B, { 'client/x.js': 'export const x = 2;\n' })), 'client/x.js');
  });
});

describe('build-compare.mjs, compressed files are decompressed and compared', () => {
  it('X identical in A and B but B\'s X.br decompresses to different content fails  [red if: compressed files are skipped]', () => {
    failsWith(compare(tree(A), tree(B, { 'client/x.js.br': brotliCompressSync(Buffer.from('export const x = 99;\n')) })), 'client/x.js.br');
  });
  it('a .gz that decompresses to different content fails  [red if: only .br is read]', () => {
    failsWith(compare(tree(A, { 'client/x.js.gz': gzipSync(Buffer.from('a')) }), tree(B, { 'client/x.js.gz': gzipSync(Buffer.from('b')) })), 'client/x.js.gz');
  });
  it('a .br that does not decompress fails the step  [red if: a corrupt file is compared as raw bytes and passes when equal]', () => {
    const bad = Buffer.from('this is not brotli');
    failsWith(compare(tree(A, { 'client/x.js.br': bad }), tree(B, { 'client/x.js.br': bad })));
  });
  it('different compressed bytes with the same decompressed content pass  [red if: the raw bytes are compared]', () => {
    const t1 = tree(A, { 'client/x.js.gz': gzipSync(Buffer.from('same'), { level: 1 }) });
    const t2 = tree(B, { 'client/x.js.gz': gzipSync(Buffer.from('same'), { level: 9, memLevel: 1 }) });
    expect(compare(t1, t2).code).toBe(0);
  });
});

describe('build-compare.mjs, token A: the stamp and its derived values', () => {
  it('a version.json without a version fails  [red if: the stamp is guessed]', () => {
    failsWith(compare(tree({ ...A, versionJson: '{"nope":1}' }), tree({ ...B, versionJson: '{"nope":2}' })), 'version');
  });
  it('a stamp that is not all digits, or shorter than 10, fails  [red if: any string is accepted as the stamp]', () => {
    for (const bad of ['12345', 'abcdefghijkl', '17963206039x7']) failsWith(compare(tree({ ...A, stamp: bad }), tree(B)), 'version');
  });
  it('the stamp token must appear in version.json after replacement  [red if: version.json is excluded from the stamp rule]', () => {
    // a version.json whose digits are not the `version` field's value cannot be the stamp: B's file says one stamp and its other files another
    failsWith(compare(tree(A), tree(B, { 'server/internal.js': 'export const app = { version: "1796320609999", hooks: 1 };\n' })), 'server/internal.js');
  });
  it('etag and br size are replaced inside the _app/version.json entry only  [red if: the entry is not found, or the rule covers other entries]', () => {
    const a = tree(A, { 'adapter-node.js': entryOf(A, A.etag, 29) });
    const b = tree(B, { 'adapter-node.js': entryOf(B, B.etag, 31) });
    expect(compare(a, b).code).toBe(0);
    // another manifest entry's etag differs: fails
    const b2 = tree(B, { 'adapter-node.js': entryOf(B, B.etag, 31).replace('s_PptuZiKiZ5xxxxxxxxxx', 's_PptuZiKiZ5yyyyyyyyyy') });
    failsWith(compare(tree(A, { 'adapter-node.js': entryOf(A, A.etag, 29) }), b2), 'adapter-node.js');
  });
  it('a difference in another field of the version.json entry (size) fails  [red if: the whole entry is normalised]', () => {
    failsWith(compare(tree(A, { 'adapter-node.js': entryOf(A, A.etag, 29, 27) }), tree(B, { 'adapter-node.js': entryOf(B, B.etag, 31, 28) })), 'adapter-node.js');
  });
  it('the etag value appearing in any other file is not replaced  [red if: the etag is replaced everywhere, not inside its entry]', () => {
    failsWith(compare(tree(A, { 'client/x.js': `export const e = "${A.etag}";\n` }), tree(B, { 'client/x.js': `export const e = "${B.etag}";\n` })), 'client/x.js');
  });
  it('a missing version.json entry in adapter-node.js fails  [red if: a build without the entry passes]', () => {
    failsWith(compare(tree(A, { 'adapter-node.js': 'const manifest = "[]";\n' }), tree(B, { 'adapter-node.js': 'const manifest = "[]";\n' })), 'adapter-node.js');
  });
});

describe('build-compare.mjs, token B: the global name', () => {
  it('a second, different __sveltekit_ value planted in B fails  [red if: every __sveltekit_ value is replaced by a pattern]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/chunks/AuthShell.js': 'export const a = "__sveltekit_abc123";\n' })), 'sveltekit');
  });
  it('a build with no __sveltekit_ global fails  [red if: zero is accepted]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/chunks/instance.js': 'export const g = 1;\n' })), 'sveltekit');
  });
  it('a global that does not occur in server/chunks/instance.js fails  [red if: the file is not required]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/chunks/instance.js': 'export const g = 1;\n', 'server/chunks/AuthShell.js': `export const a = "${B.glob}";\n` })), 'instance.js');
  });
  it('swapping the one name for the token changes no code around it; a use added in B leaves a difference  [red if: the name is replaced with its surroundings]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/chunks/instance.js': `globalThis.${B.glob} = {};\nglobalThis.${B.glob}.hook = 1;\nexport const g = "${B.glob}";\n` })), 'server/chunks/instance.js');
  });
});

describe('build-compare.mjs, token C: the file-URL ids', () => {
  it('maps whose ids differ in count fail  [red if: the count is not compared]', () => {
    failsWith(compare(tree(A), tree({ ...B, ids: B.ids.slice(0, 2) })), 'AuthShell.js.map');
  });
  it('maps whose ids appear in a different order fail  [red if: ids are numbered by value, not by first appearance]', () => {
    const order = (ids: string[]) => ({ 'server/chunks/AuthShell.js.map': JSON.stringify({ version: 3, sourcesContent: ids.map((i) => `import "file:///ROLLDOWN_FILE_URL_${i}";`) }) });
    const a = tree(A, order([A.ids[0]!, A.ids[1]!, A.ids[0]!]));
    const b = tree(B, order([B.ids[0]!, B.ids[0]!, B.ids[1]!]));
    failsWith(compare(a, b), 'AuthShell.js.map');
  });
  it('an id outside a .map file fails  [red if: ids are replaced in every file]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/chunks/AuthShell.js': `export const a = "ROLLDOWN_FILE_URL_${B.ids[0]}";\n` })), 'server/chunks/AuthShell.js');
    failsWith(compare(tree(A, { 'server/chunks/AuthShell.js': `export const a = "ROLLDOWN_FILE_URL_${A.ids[0]}";\n` }), tree(B, { 'server/chunks/AuthShell.js': `export const a = "ROLLDOWN_FILE_URL_${B.ids[0]}";\n` })), 'server/chunks/AuthShell.js');
  });
  it('a literal other than an id in a map is compared as it is  [red if: the map is skipped]', () => {
    failsWith(compare(tree(A), tree(B, { 'server/chunks/AuthShell.js.map': JSON.stringify({ version: 3, sourcesContent: [...B.ids.map((i) => `import "file:///ROLLDOWN_FILE_URL_${i}";`), 'export const planted = 1;'] }) })), 'AuthShell.js.map');
  });
});
