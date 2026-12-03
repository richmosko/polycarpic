// POLY-143 ruling §2 (form A), the static half: F6, F8, F9, F10 and the support.ts contract (A7, A8). The behavioural half is
// apps/web/tests/unit/client-address.test.ts (F1, F2, F4, F5) and apps/web/tests/e2e/client-address.spec.ts (F2, F3, F7).
// Static pins are not the proof of F6, F9 and F10: those are shown by the image job and the db job. These pin that the checks exist,
// so a removal fails here first. Titles end [red if: ...].
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, steps, wf } from './helpers.ts';

const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const E2E = 'apps/web/tests/e2e';
const specs = () => readdirSync(join(ROOT, E2E)).filter((f) => f.endsWith('.spec.ts'));
const importsTestFrom = (src: string, from: RegExp): boolean =>
  [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)].some(([, names, mod]) => from.test(mod!) && /\btest\b/.test(names!.replace(/\btype\s+\w+/g, '')));

describe('F8 which specs take the per-test address', () => {
  it('rate-limit.spec.ts takes `test` from @playwright/test and not from support.ts  [red if: the 429 spec gets a private address, so it no longer proves the shared limit (A5)]', () => {
    const src = read(`${E2E}/rate-limit.spec.ts`);
    expect(importsTestFrom(src, /^@playwright\/test$/)).toBe(true);
    expect(importsTestFrom(src, /support/)).toBe(false);
  });
  it('every other spec that calls slot() takes `test` from support.ts  [red if: a spec waits for a limiter slot on an address its browser does not use]', () => {
    for (const f of specs().filter((s) => s !== 'rate-limit.spec.ts')) {
      const src = read(`${E2E}/${f}`);
      if (!/\bslot\(/.test(src)) continue;
      expect(importsTestFrom(src, /support/), f).toBe(true);
      expect(importsTestFrom(src, /^@playwright\/test$/), `${f} must not also import Playwright's own test`).toBe(false);
    }
  });
  // A helper "reaches slot()" when its body calls slot( or another reaching helper (signInUi, freshHold, hold, ...). Declarations are split at top-level
  // `function` / `const` / `export` lines of the non-spec e2e files; the fixpoint follows calls between them.
  // Spec files count too: helpers such as freshHold and hold are declared inside the held-page spec itself.
  const HELPER_FILES = () => readdirSync(join(ROOT, E2E)).filter((f) => f.endsWith('.ts') && !/\.spec\.ts$/.test(f) && !['serve.ts', 'client-address.ts', 'vite.preview.config.ts'].includes(f));
  const declarations = (src: string): Record<string, string> => {
    const out: Record<string, string> = {};
    const heads = [...src.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?\s+(\w+)|const\s+(\w+)\s*=)/gm)];
    heads.forEach((m, i) => { out[m[1] ?? m[2]!] = src.slice(m.index!, heads[i + 1]?.index ?? src.length); });
    return out;
  };
  const reaching = (files: Record<string, string>): Set<string> => {
    const decls = Object.assign({}, ...Object.values(files).map(declarations)) as Record<string, string>;
    const hit = new Set<string>(Object.keys(decls).filter((n) => n !== 'slot' && /\bslot\(/.test(decls[n]!)));
    for (let grew = true; grew;) {
      grew = false;
      for (const [n, body] of Object.entries(decls)) if (!hit.has(n) && n !== 'slot' && [...hit].some((h) => new RegExp(`\\b${h}\\(`).test(body))) { hit.add(n); grew = true; }
    }
    return hit;
  };
  const callsOf = (src: string, names: string[]) => names.filter((n) => new RegExp(`\\b${n}\\(`).test(src));
  /** The text of each `beforeAll(...)` call, found by matching its parentheses. */
  const beforeAlls = (src: string): string[] => [...src.matchAll(/\bbeforeAll\(/g)].map((m) => {
    let depth = 0, i = m.index! + m[0].length - 1;
    for (; i < src.length; i++) { if (src[i] === '(') depth++; else if (src[i] === ')' && --depth === 0) break; }
    return src.slice(m.index!, i + 1);
  });
  /** Calls in `body` to a reaching helper (or slot) whose argument list names no address. */
  const unaddressed = (body: string, names: string[]): string[] => names.flatMap((n) => [...body.matchAll(new RegExp(`\\b${n}\\(`, 'g'))].flatMap((m) => {
    let depth = 0, i = m.index! + m[0].length - 1;
    for (; i < body.length; i++) { if (body[i] === '(') depth++; else if (body[i] === ')' && --depth === 0) break; }
    return /address|SHARED|addressFor/i.test(body.slice(m.index!, i + 1)) ? [] : [n];
  }));
  const realFiles = (spec?: string) => Object.fromEntries([...HELPER_FILES().map((f) => [f, read(`${E2E}/${f}`)]), ...(spec ? [[spec, read(`${E2E}/${spec}`)]] : [])]); // a spec's own helpers apply to that spec only
  it('the helper analysis can fail: a fixture helper calling slot() is found through two levels, and an addressed call is not flagged  [red if: the analysis finds nothing]', () => {
    const r = reaching({ 'h.ts': 'export async function inner() { await slot("/x"); }\nexport async function outer() { await inner(); }\nexport function pure() { return 1; }\n' });
    expect([...r].sort()).toEqual(['inner', 'outer']);
    expect(unaddressed('test.beforeAll(async () => { await outer(); await inner(addressFor(0, 1)); });', ['outer', 'inner'])).toEqual(['outer']);
  });
  it('the real helpers reach slot(): signInUi at least  [red if: the analysis misses the helpers the specs use]', () => {
    const r = reaching(realFiles());
    expect(r.has('signInUi')).toBe(true);
    expect(r.size).toBeGreaterThanOrEqual(2);
  });
  it('every chromium spec that reaches slot(), directly or through a helper, takes `test` from support.ts  [red if: a spec makes shared-address sign-ins from Playwright\'s own test (passkey-offer.spec.ts did four)]', () => {
    const namesFor = (f: string) => ['slot', ...reaching(realFiles(f))];
    for (const f of specs().filter((x) => x !== 'rate-limit.spec.ts')) {
      const src = read(`${E2E}/${f}`);
      const names = namesFor(f);
      if (callsOf(src, names).length === 0) continue;
      expect(importsTestFrom(src, /support/), `${f} reaches slot() through ${callsOf(src, names).join(', ')}`).toBe(true);
      expect(importsTestFrom(src, /^@playwright\/test$/), `${f} must not also import Playwright's own test`).toBe(false);
    }
  });
  it('no beforeAll in a spec reaches slot() without passing an address  [red if: a hook signs in on the shared address, since an automatic test fixture does not run in beforeAll (held-page Tess and Pk2 hooks)]', () => {
    const namesFor = (f: string) => ['slot', ...reaching(realFiles(f))];
    const bad: string[] = [];
    for (const f of specs().filter((x) => x !== 'rate-limit.spec.ts')) for (const hook of beforeAlls(read(`${E2E}/${f}`))) {
      const u = unaddressed(hook, namesFor(f));
      if (u.length) bad.push(`${f}: ${[...new Set(u)].join(', ')}`);
    }
    expect(bad).toEqual([]);
  });
  it('every slot() on a provider-stack path (B/...) passes SHARED: the provider stack has one real bucket, whatever address the browser sends  [red on viewer-gate.spec.ts:284 until it passes 5, SHARED]', () => {
    const calls: string[] = [];
    for (const f of specs()) {
      const src = read(`${E2E}/${f}`);
      for (const m of src.matchAll(/\bslot\(\s*(['"`])B\/[^'"`]*\1([^)]*)\)/g)) calls.push(`${f}: ${m[0]}`);
    }
    expect(calls.length, 'the specs call slot() on B/ paths').toBeGreaterThan(3);
    const bad = calls.filter((c) => !/,\s*[^,)]+,\s*SHARED\s*$/.test(c.replace(/\)\s*$/, '')));
    expect(bad).toEqual([]);
  });
  it('the B/ detector can fail: a bare slot(\'B/x\') and one with a private address are found, slot(\'B/x\', 5, SHARED) is not  [red if: the pattern matches nothing]', () => {
    const isBad = (s: string) => { const m = /\bslot\(\s*(['"`])B\/[^'"`]*\1([^)]*)\)/.exec(s)!; return !/,\s*[^,)]+,\s*SHARED\s*$/.test(m[0].replace(/\)\s*$/, '')); };
    expect(isBad("slot('B/sign-in/social')")).toBe(true);
    expect(isBad("slot('B/sign-in/social', 5, e2eAddress)")).toBe(true);
    expect(isBad("slot('B/sign-in/social', 5, SHARED)")).toBe(false);
  });
  // The client-address spec's F7 signs a seeded user into the set-up dialog and sends a code, which changes that user's second-step state. A state file it
  // uses must belong to it alone, or whichever spec runs second finds the user already past the password step (Pia, second-step.spec.ts:145).
  it('client-address.spec.ts uses no storageState file that any other spec uses  [red on pia.json, which second-step.spec.ts also uses]', () => {
    const files = (src: string) => [...src.matchAll(/\.auth\/([\w-]+)\.json/g)].map((m) => m[1]!);
    const mine = new Set(files(read(`${E2E}/client-address.spec.ts`)));
    expect(mine.size, 'the spec names a seeded state file').toBeGreaterThan(0);
    const shared: string[] = [];
    for (const f of specs().filter((x) => x !== 'client-address.spec.ts')) for (const n of files(read(`${E2E}/${f}`))) if (mine.has(n)) shared.push(`${n}.json also used by ${f}`);
    expect(shared).toEqual([]);
  });
  it('the forged-address test (second-step-misc 7b) sends no e2e header and keeps its own request context  [red if: the test gets the header and asserts the wrong address (A6)]', () => {
    const src = read(`${E2E}/second-step-misc.spec.ts`);
    const at = src.indexOf('spec 7b / R8');
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(at, src.indexOf('Settings → Sign-in and second step'));
    expect(block).toMatch(/pwRequest\.newContext/);
    expect(block).not.toMatch(/x-e2e-client-address/i);
    expect(block).not.toMatch(/e2eAddress/);
  });
});

describe('support.ts: the fixture, the per-address ledger (A7, A8)', () => {
  const src = () => read(`${E2E}/support.ts`);
  it('exports `test` with an automatic fixture that sets the header on the context, and an `e2eAddress` fixture  [red if: tests share one address]', () => {
    expect(src()).toMatch(/export const test\s*=/);
    expect(src()).toMatch(/setExtraHTTPHeaders/);
    expect(src()).toMatch(/x-e2e-client-address|E2E_ADDRESS_HEADER/);
    expect(src()).toMatch(/e2eAddress/);
    expect(src()).toMatch(/auto:\s*true/);
    expect(src()).toMatch(/addressFor\(/);
  });
  it('keys the ledger by address and path; quiet() and the rate-limit spec keep the shared key  [red if: the ledger stays one bucket per path]', () => {
    expect(src()).toMatch(/slot\(path[^)]*\)[\s\S]{0,600}(address|e2eAddress|currentAddress)/);
    expect(src()).toMatch(/quiet\([^)]*\)[\s\S]{0,400}(shared|SHARED)/);
  });
  it('lists the tests that wait on purpose in one place, with a reason each (S2)  [red if: a wait from an unlisted test cannot be told from a listed one]', () => {
    // ruling at 62e88c9f: the list is apps/web/tests/e2e/expected-waits.json ({ "<exact title path>": "<reason>" }); support.ts imports it and holds no copy
    // ruling at b9cffee0: the shape is { byTitle: { "<title>": "<reason>" }, byPrefix: [ { pathPrefix, address, specs, reason } ] }
    const file = JSON.parse(read('apps/web/tests/e2e/expected-waits.json')) as { byTitle?: Record<string, unknown>; byPrefix?: Record<string, unknown>[] };
    expect(Object.keys(file).sort(), 'only byTitle and byPrefix').toEqual(['byPrefix', 'byTitle']);
    const list = file.byTitle!;
    const entries = Object.entries(list);
    expect(Array.isArray(list)).toBe(false);
    expect(entries.length, 'at least the R3.5 test').toBeGreaterThan(0);
    expect(entries.filter(([t]) => t.startsWith('rate-limit.spec.ts › ')).length, 'the rate-limit spec\'s two tests').toBe(2);
    expect(file.byPrefix, 'one prefix entry, for the provider stacks').toHaveLength(1);
    const e = file.byPrefix![0]!;
    expect(e.address).toBe('shared');
    expect(typeof e.pathPrefix === 'string' && e.pathPrefix !== '' && (e.pathPrefix as string).endsWith('/'), 'a non-empty prefix ending in /').toBe(true);
    expect(e.pathPrefix).toBe('B/');
    expect([...(e.specs as string[])].sort()).toEqual(['providers.spec.ts', 'viewer-gate.spec.ts']);
    expect(typeof e.reason === 'string' && (e.reason as string).trim() !== '', 'a reason').toBe(true);
    for (const [title, reason] of entries) {
      expect(title.trim(), 'a title').not.toBe('');
      expect(typeof reason === 'string' && reason.trim() !== '', `a reason for ${title}`).toBe(true);
    }
    expect(entries.some(([, r]) => /R3\.5/.test(String(r))), 'the R3.5 entry names its rule').toBe(true);
    expect(src()).toMatch(/expected-waits\.json/);
    expect(src()).not.toMatch(/EXPECTED_WAITS\s*(:\s*[^=]+)?=\s*\{\s*['"`]/); // no inline copy of the list
  });
});

describe('F6 the release image has no Vite', () => {
  const docker = () => read('Dockerfile');
  const finalStage = () => docker().split(/^FROM /m).at(-1)!;
  it('the final stage of the Dockerfile names no vite, and its entry runs no Vite  [red if: a vite binary or a vite entry reaches the last stage]', () => {
    expect(finalStage()).not.toMatch(/\bvite\b/i);
    expect(finalStage()).not.toMatch(/node_modules\/\.bin\/vite/);
    const entry = [...finalStage().matchAll(/^(ENTRYPOINT|CMD)\s+(.*)$/gm)].map((m) => m[2]).join('\n');
    expect(entry).not.toMatch(/vite/i);
  });
  it('the production install stays --prod, and image.sh check looks for the binary  [red if: --prod is dropped, or the check for node_modules/.bin/vite is removed]', () => {
    expect(docker()).toMatch(/pnpm install --frozen-lockfile --prod/);
    expect(read('infra/ci/image.sh')).toMatch(/\.bin\/vite/);
  });
});

describe('F10 nothing e2e reaches the release', () => {
  const image = () => read('infra/ci/image.sh');
  it('image.sh check searches the header name over all of /app, the 198.18. range only in /app/apps, /app/packages and /app/bin, and the proxy module  [red if: any search is removed, or the range search covers node_modules]', () => {
    // The header name is written split in image.sh (so the check does not match its own script): that the search finds it is shown by image-f10.test.ts.
    expect(image()).toMatch(/\bhdr="\$\(grep -rIl -e \S+ \/app\b/);
    expect(image()).toMatch(/198\\?\.18\\?\./);
    expect(image()).toMatch(/client-address(\.ts|\.js|\b)/);
    const range = image().split('\n').filter((l) => /198\\?\.18\\?\./.test(l)).join('\n');
    for (const d of ['/app/apps', '/app/packages', '/app/bin']) expect(range, d).toContain(d);
    expect(range).not.toMatch(/node_modules/);
  });
  it('image.sh check asserts /app/apps/web/tests does not exist, and .dockerignore excludes apps/web/tests  [red if: the .dockerignore line is removed, or the existence check is dropped (seceng 2)]', () => {
    expect(image()).toMatch(/\/app\/apps\/web\/tests/);
    expect(read('.dockerignore').split('\n').map((l) => l.trim().replace(/\/$/, ''))).toContain('apps/web/tests');
  });
  it('F13: apps/web/vite.config.ts names nothing e2e: no tests/, client-address, x-e2e-client-address, 198.18, POLY_E2E, and no dynamic import(  [red if: the import or variable of d41a0279 comes back]', () => {
    const cfg = read('apps/web/vite.config.ts');
    for (const [what, re] of [['tests/', /tests\//], ['client-address', /client-address/i], ['x-e2e-client-address', /x-e2e-client-address/i], ['198.18', /198\.1[89]/], ['POLY_E2E', /POLY_E2E/], ['a dynamic import(', /\bimport\s*\(/]] as const) expect(cfg, what).not.toMatch(re);
  });
  it('F13 detector can fail: each forbidden thing added to a copy of the config is found  [red if: the pattern matches nothing]', () => {
    const cfg = read('apps/web/vite.config.ts');
    for (const add of ["const m = await import('./tests/e2e/client-address.ts');", "const h = 'x-e2e-client-address';", "const r = '198.18.0.0';", 'const v = process.env.POLY_E2E_CLIENT_ADDRESS_HEADER;']) {
      expect(/tests\/|client-address|198\.1[89]|POLY_E2E|\bimport\s*\(/i.test(`${cfg}\n${add}\n`), add).toBe(true);
    }
  });
  it('F14: nothing the base config reads sits in a directory .dockerignore excludes, so a tree without apps/web/tests builds  [red if: the config or a file it imports names a path under tests/ (d41a0279 failed with UNRESOLVED_IMPORT)]', () => {
    const ignored = read('.dockerignore').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('!') && !/[*]/.test(l));
    const underIgnoredDir = (rel: string) => ignored.some((g) => rel === g || rel.startsWith(`${g.replace(/\/$/, '')}/`));
    const seen = new Set<string>();
    const walk = (rel: string) => {
      if (seen.has(rel)) return;
      seen.add(rel);
      for (const m of read(rel).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const target = join(dirname(rel), m[1]!);
        expect(underIgnoredDir(target), `${rel} imports ${m[1]}, which .dockerignore keeps out of the build context`).toBe(false);
        for (const ext of ['', '.ts', '.js']) {
          try { if (statSync(join(ROOT, target + ext)).isFile()) { if (/\.(ts|js)$/.test(target + ext)) walk(target + ext); break; } } catch { /* try the next extension */ }
        }
      }
    };
    walk('apps/web/vite.config.ts');
    expect(seen.size, 'the walk reached the config and the files it imports').toBeGreaterThan(2);
  });
  // The fault: SHIPPED src importing the e2e module or carrying its header. Unit-test files (*.test.ts, *.spec.ts) are not shipped and may name them
  // (auth-busy.test.ts does); a non-test file is checked for an import of the module and for the header name and the variable name.
  const IMPORTS_E2E = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"][^'"]*(?:tests\/e2e|client-address)[^'"]*['"]/;
  const NAMES_SEAM = /x-e2e-client-address|POLY_E2E/;
  const shipped = (p: string) => /\.(ts|js|svelte)$/.test(p) && !/\.(test|spec)\.(ts|js)$/.test(p);
  const offending = (files: Record<string, string>) => Object.keys(files).filter((f) => shipped(f) && (IMPORTS_E2E.test(files[f]!) || NAMES_SEAM.test(files[f]!)));
  it('the narrowed detector can fail: a planted import or header name in a non-test src file is flagged, a test file naming the path is not  [red if: the pattern matches nothing]', () => {
    expect(offending({ 'apps/web/src/hooks.ts': "import { e2eAuthProxy } from '../tests/e2e/client-address';" })).toEqual(['apps/web/src/hooks.ts']);
    expect(offending({ 'apps/web/src/a.ts': "const m = await import('../../tests/e2e/client-address.ts');" })).toEqual(['apps/web/src/a.ts']);
    expect(offending({ 'apps/web/src/a.svelte': "const h = 'x-e2e-client-address';" })).toEqual(['apps/web/src/a.svelte']);
    expect(offending({ 'apps/web/src/auth-busy.test.ts': "// see tests/e2e/auth-busy.spec.ts\nimport x from '../tests/e2e/client-address';" })).toEqual([]);
    expect(offending({ 'apps/web/src/b.ts': '// the e2e specs live in tests/e2e' })).toEqual([]);
  });
  it('no shipped (non-test) file under apps/web/src imports the e2e module or names its header or variable  [red if: product code imports the e2e proxy module]', () => {
    const walk = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    const files = Object.fromEntries(walk('apps/web/src').filter(shipped).map((f) => [f, read(f)]));
    expect(Object.keys(files).length).toBeGreaterThan(10);
    expect(offending(files)).toEqual([]);
  });
});

// seceng's last pin on item 2: the F11 equality test compares configs and cannot see command-line flags. A preview started with --host binds beyond localhost,
// and a LAN client would then pick its own address. Every `vite preview` command the e2e harness starts carries no --host (nor -h, nor --host=...).
describe('the e2e preview commands carry no --host', () => {
  const HARNESS = ['apps/web/tests/e2e/serve.ts', 'apps/web/tests/e2e/providers.ts'];
  /** The quoted-argument lists in a source text that contain 'preview', as arrays of their words. */
  const previewCommands = (src: string): string[][] => [...src.matchAll(/\[([^\]\n]*'preview'[^\]\n]*)\]/g)].map((m) => [...m[1]!.matchAll(/'([^']*)'/g)].map((w) => w[1]!));
  const hostFlags = (cmd: string[]) => cmd.filter((w) => /^(--host(=.*)?|-h)$/.test(w));
  it('serve.ts and providers.ts start previews, and none has --host  [red if: --host is added to a preview command]', () => {
    const all = HARNESS.flatMap((f) => previewCommands(read(f)));
    expect(all.length, 'both harness files start a preview').toBeGreaterThanOrEqual(2);
    for (const cmd of all) expect(hostFlags(cmd), cmd.join(' ')).toEqual([]);
  });
  it('the detector can fail: --host, --host=0.0.0.0 and -h in a copy of a preview command are found  [red if: the pattern matches nothing]', () => {
    const src = read('apps/web/tests/e2e/serve.ts');
    for (const flag of ["'--host'", "'--host=0.0.0.0'", "'-h'"]) {
      const bad = src.replace("'--strictPort']", `'--strictPort', ${flag}]`);
      expect(bad).not.toBe(src);
      expect(previewCommands(bad).flatMap(hostFlags).length, flag).toBe(1);
    }
  });
});
