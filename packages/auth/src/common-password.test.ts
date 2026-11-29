// POLY-168 (ruling @ ecc85d89 R1-R3; seceng P1-P7, P11, P13, S1). The common-password check module and its bundled list. Pure: no
// database. The route behaviour is in tests/db/provider-routes.test.ts; start refusal is in apps/auth/src/common-password-start.test.ts.
// Names assumed from the ruling: commonPasswordCheck, SET_PATHS, normalise, isCommonPassword(set, pw) -> boolean,
// loadCommonPasswords(path) -> Set, CommonPasswordListError, commonPasswordList(). The module imports ./route-policy.ts so that
// SET_PATHS comes from the setsPassword flag (R1.2). Titles end with [red if: <mutation>].
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { CommonPasswordListError, SET_PATHS, commonPasswordCheck, commonPasswordList, isCommonPassword, loadCommonPasswords, normalise } from './common-password.ts';
import { AUTH_ROUTES } from './route-policy.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const DATA = join(HERE, '..', 'data');
const LIST = join(DATA, 'common-passwords.txt');
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

// P1, P3 (seceng): the pinned upstream. P4: the context words the generator adds.
const COMMIT = 'c205c36a445bff37f8e58a9ec829105cd4975c58';
const UPSTREAM_SHA = '424a3e03a17df0a2bc2b3ca749d81b04e79d59cb7aeec8876a5a3f308d0caf51';
const LICENCE_SHA = '3dbdc93d5f8829de0941744841730a09c106d0732e5ae0e98ca1d77be7ded66c';
const MEASURED_WITHOUT_CONTEXT = 117_572; // seceng P2: the distinct upstream entries of 10 or more under P5
const CONTEXT = ['polycarpic', 'polycarpic1', 'polycarpic123', 'polycarpic!', 'polycarpic2026'];

describe('R1: the seam', () => {
  it('the plugin id is common-password  [red if: the plugin is renamed or absent]', () => {
    expect(commonPasswordCheck().id).toBe('common-password');
  });
  it('the checked set is exactly the three HTTP set paths  [red if: a set path is dropped, or a sign-in or verify path is added]', () => {
    expect([...SET_PATHS].sort()).toEqual(['/change-password', '/reset-password', '/sign-up/email']);
  });
  it('SET_PATHS is derived from the setsPassword flag of AUTH_ROUTES  [red if: the two lists are written separately and drift]', () => {
    const flagged = Object.entries(AUTH_ROUTES as Record<string, { setsPassword?: true }>).filter(([, r]) => r.setsPassword).map(([p]) => p);
    expect([...SET_PATHS].sort()).toEqual(flagged.sort());
  });
  it('S1: with no endpoint context the original hash is called with the value as typed, a listed or short one too, and nothing throws  [red if: the wrapper uses the throwing context getter, or checks every hash]', async () => {
    const original = vi.fn(async (pw: string) => `hashed:${pw}`);
    const ctx: any = { password: { hash: original, verify: async () => true } };
    const r: any = await (commonPasswordCheck() as any).init(ctx);
    const hash: (pw: string) => Promise<string> = r?.context?.password?.hash ?? ctx.password.hash;
    expect(hash, 'init replaces password.hash').not.toBe(original);
    for (const pw of ['1234567890', ' QWERTYUIOP ', 'short']) expect(await hash(pw), pw).toBe(`hashed:${pw}`);
    expect(original.mock.calls.map((c) => c[0])).toEqual(['1234567890', ' QWERTYUIOP ', 'short']);
  });
});

describe('P5: one matching rule', () => {
  const cases: [string, string, string][] = [
    ['case', 'PASSWORD1234', 'password1234'],
    ['surrounding spaces and a tab', ' \tpassword1234  ', 'password1234'],
    ['full-width digits and letters (NFKC)', 'ｐａｓｓｗｏｒｄ１２３４', 'password1234'],
    ['a ligature (NFKC)', 'ﬁreﬁghter1', 'firefighter1'],
    ['inner spaces are kept', 'pass word 1234', 'pass word 1234'],
  ];
  for (const [label, input, out] of cases)
    it(`${label}  [red if: that step of NFKC, trim, toLowerCase is dropped, or inner spaces are removed]`, () => {
      expect(normalise(input)).toBe(out);
    });
  it('the locale does not change the result: toLowerCase, never toLocaleLowerCase  [red if: a Turkish locale folds I to a dotless i]', () => {
    expect(readFileSync(join(HERE, 'common-password.ts'), 'utf8')).not.toMatch(/toLocale(Lower|Upper)Case\s*\(/);
  });
});

describe('the lookup', () => {
  const set = new Set(['password1234']);
  it('a listed value is common in any case, with surrounding spaces and full-width  [red if: the candidate is not normalised]', () => {
    for (const pw of ['password1234', 'PassWord1234', '  password1234 ', 'ｐａｓｓｗｏｒｄ１２３４']) expect(isCommonPassword(set, pw), pw).toBe(true);
  });
  it('the whole value only: a listed entry inside a longer password, a prefix of it and an inner-space variant are not common  [red if: substring, prefix or space-stripping match]', () => {
    for (const pw of ['xxpassword1234', 'password1234 and a quiet harbour', 'password123', 'password 1234']) expect(isCommonPassword(set, pw), pw).toBe(false);
  });
  it('P13: an empty or unloaded set throws, it never accepts  [red if: the guard is removed, so no list means every password passes]', () => {
    for (const bad of [new Set<string>(), undefined, null]) {
      let thrown: unknown;
      let returned: unknown = 'nothing';
      try { returned = isCommonPassword(bad as never, 'a quiet harbour at dawn'); } catch (e) { thrown = e; }
      expect(returned, String(bad)).toBe('nothing');
      expect(thrown, String(bad)).toBeInstanceOf(Error);
      expect((thrown as { statusCode?: number }).statusCode ?? 500, String(bad)).toBe(500);
      expect(String((thrown as Error).message), String(bad)).not.toMatch(/quiet harbour/);
    }
  });
  it('the bundled list loads, holds known common passwords of 10 or more, and not an unlisted one  [red if: the list is empty, unfiltered or not wired]', () => {
    const bundled = commonPasswordList();
    for (const pw of ['1234567890', 'qwertyuiop', 'password123', 'polycarpic']) expect(isCommonPassword(bundled, pw), pw).toBe(true);
    for (const pw of ['correct horse battery staple 1', 'Zq7#vK2mXp']) expect(isCommonPassword(bundled, pw), pw).toBe(false);
    expect(commonPasswordList(), 'memoised').toBe(bundled);
  });
});

// ---- R3.1, R3.2; P1-P4: the committed files -------------------------------------------------------------------------------------------------
const listText = () => readFileSync(LIST, 'utf8');
const entries = () => listText().split('\n').filter((l, i, a) => !(i === a.length - 1 && l === ''));

describe('P1-P4: the bundled list and what travels with it', () => {
  it('every entry equals its own normalise, is 10 to 128 long, unique and sorted, with LF ends  [red if: the file is hand-edited, unfiltered, or not made by the one normalise]', () => {
    expect(listText()).not.toMatch(/\r/);
    const e = entries();
    expect(e.filter((x) => normalise(x) !== x).slice(0, 3)).toEqual([]);
    expect(e.filter((x) => x.length < 10 || x.length > 128).slice(0, 3)).toEqual([]);
    expect(new Set(e).size).toBe(e.length);
    expect(e.findIndex((x, i) => i > 0 && !(e[i - 1]! < x))).toBe(-1);
  });
  it('it holds the context words and about the measured count (well over the ASVS 6.2.4 floor of 3,000)  [red if: the top 100,000 is used, or the context words are left out]', () => {
    const e = new Set(entries());
    for (const w of CONTEXT) expect(e.has(w), w).toBe(true);
    expect(e.size).toBeGreaterThanOrEqual(MEASURED_WITHOUT_CONTEXT);
    expect(e.size).toBeLessThanOrEqual(MEASURED_WITHOUT_CONTEXT + 20);
  });
  it("the file's SHA-256 and count are pinned in common-password.ts and stated in data/README.md  [red if: the file changes and the pins do not, or no pin exists]", () => {
    const digest = sha(readFileSync(LIST));
    const count = entries().length;
    const src = readFileSync(join(HERE, 'common-password.ts'), 'utf8');
    expect(src, 'the digest constant').toContain(digest);
    expect(src.replace(/(\d)_(?=\d)/g, '$1'), 'the count constant').toMatch(new RegExp(`\\b${count}\\b`));
    const readme = readFileSync(join(DATA, 'README.md'), 'utf8');
    for (const s of [digest, COMMIT, UPSTREAM_SHA, 'xato-net-10-million-passwords-1000000.txt', 'MIT']) expect(readme, s).toContain(s);
    expect(readme.replace(/(\d)[,_](?=\d{3})/g, '$1')).toContain(String(count));
  });
  it("P3: SECLISTS-LICENSE is SecLists' MIT LICENSE verbatim  [red if: the notice is missing or reworded]", () => {
    expect(sha(readFileSync(join(DATA, 'SECLISTS-LICENSE')))).toBe(LICENCE_SHA);
  });
  it('P4: the generator pins the commit and the upstream SHA-256, uses the exported normalise, and no build step fetches the list  [red if: the generator has its own rule or no pin, or the image build downloads the list]', () => {
    const gen = readFileSync(join(DATA, 'generate.ts'), 'utf8');
    for (const s of [COMMIT, UPSTREAM_SHA]) expect(gen, s).toContain(s);
    expect(gen).toMatch(/import\s*\{[^}]*\bnormalise\b[^}]*\}\s*from\s*['"]\.\.\/src\/common-password\.ts['"]/);
    expect(gen).not.toMatch(/\.normalize\s*\(/);
    expect(readFileSync(join(ROOT, 'Dockerfile'), 'utf8')).not.toMatch(/SecLists|generate\.ts|xato-net/i);
  });
});

describe('R3.4, P12: the loader refuses a list that is not the committed one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'poly168-list-'));
  const put = (name: string, text: string) => { const p = join(dir, name); writeFileSync(p, text); return p; };
  const faulty: [string, () => string][] = [
    ['missing', () => join(dir, 'no-such-file.txt')],
    ['unreadable (a directory)', () => dir],
    ['empty', () => put('empty.txt', '')],
    ['one entry altered', () => put('altered.txt', listText().replace('\nqwertyuiop\n', '\nqwertyuiox\n'))],
    ['short count (the last entry dropped)', () => put('short.txt', `${entries().slice(0, -1).join('\n')}\n`)],
    ['an entry added that is not normalised', () => put('raw.txt', `${listText()}ZZZZ Not Normalised\n`)],
  ];
  for (const [label, make] of faulty)
    it(`${label}: throws CommonPasswordListError, whose message quotes no entry  [red if: the digest, count or empty check is removed]`, () => {
      const path = make();
      let thrown: unknown;
      try { loadCommonPasswords(path); } catch (e) { thrown = e; }
      expect(thrown).toBeInstanceOf(CommonPasswordListError);
      expect(String((thrown as Error).message)).not.toMatch(/qwertyuio|1234567890|Not Normalised|polycarpic123/i);
    });
  it('control: an untouched copy loads with every entry  [red if: the loader refuses everything, so the cases above prove nothing]', () => {
    const copy = put('copy.txt', listText());
    expect(loadCommonPasswords(copy).size).toBe(entries().length);
  });
});

// ---- R2, P11: no outside call -------------------------------------------------------------------------------------------------------------
describe('P11: the module reaches no network', () => {
  it('imports only node:fs, node:crypto, node:url, better-auth and @better-auth/core; no fetch, no dynamic import; no haveIBeenPwned  [red if: an HTTP client, DNS or the online check is added]', () => {
    const src = readFileSync(join(HERE, 'common-password.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const specs = [...src.matchAll(/(?:\bfrom\s*|^\s*import\s*)['"]([^'"]+)['"]/gm)].map((m) => m[1]!);
    expect(specs.length).toBeGreaterThan(0);
    const allowed = /^(node:(fs|crypto|url)|better-auth(\/.*)?|@better-auth\/core(\/.*)?|\.\/route-policy\.ts)$/;
    expect(specs.filter((s) => !allowed.test(s))).toEqual([]);
    expect(src).not.toMatch(/\bfetch\s*\(|\bimport\s*\(|\brequire\s*\(|haveIBeenPwned|pwnedpasswords/i);
    expect(readFileSync(join(HERE, 'options.ts'), 'utf8')).not.toMatch(/haveIBeenPwned/);
  });
});

// ---- R1.2, S1: nothing of ours hashes or sets a password outside the checked paths -----------------------------------------------------------
const OWN_CALL = /\bsetPassword\s*\(|\bpassword\??\.hash\s*\(|\bhashPassword\s*\(/;
// One pass, so whichever comment opens first wins: a `/*` inside a line comment ("/api/auth/*") opens no block that hides code (POLY-170).
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, '');
const ownCalls = (files: Record<string, string>) => Object.entries(files).filter(([, text]) => OWN_CALL.test(stripComments(text))).map(([f]) => f);
const SKIP = new Set(['node_modules', 'build', 'dist', '.svelte-kit', '.turbo', 'tests', 'test-results', 'playwright-report']);
function sources(dir: string, out: Record<string, string> = {}): Record<string, string> {
  for (const n of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, n.name);
    if (n.isDirectory()) { if (!SKIP.has(n.name)) sources(p, out); }
    else if (/\.(ts|js|mjs|svelte)$/.test(n.name) && !/\.(test|spec)\./.test(n.name)) out[relative(ROOT, p)] = readFileSync(p, 'utf8');
  }
  return out;
}

describe('R1.2, S1: our own source never hashes or sets a password', () => {
  it('the scanner sees each of the three call forms and ignores a comment  [red if: the pattern misses a form, so the scan below proves nothing]', () => {
    expect(ownCalls({ a: 'await auth.api.setPassword({ body })', b: 'await ctx.password.hash(pw)', c: 'await hashPassword(pw)', d: '// password.hash( in a comment\n/* setPassword( */' })).toEqual(['a', 'b', 'c']);
  });
  it('no source in packages/** or apps/** (tests excluded) calls setPassword(, password.hash( or hashPassword(  [red if: server code sets a password where no endpoint path is, so the wrapper passes it unchecked]', () => {
    const files = { ...sources(join(ROOT, 'packages')), ...sources(join(ROOT, 'apps')) };
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['packages/auth/src/options.ts', 'apps/auth/src/main.ts']));
    const found = ownCalls(files);
    expect(SET_PATHS.has('/set-password') ? found.filter((f) => !/setPassword\s*\(/.test(files[f]!)) : found).toEqual([]);
  });
});

// ---- R1.4c, P7: every password.hash( site in the library is classified ---------------------------------------------------------------------
type Row = { pkg: string; file: string; line: number; class: 'set' | 'timing' | 'server-only' | 'not-loaded'; route?: string };
const NOT_LOADED = /^plugins\/(admin|phone-number|email-otp|username)\//;
function hashSites(pkg: string): { pkg: string; file: string; line: number }[] {
  const base = join(realpathSync(join(HERE, '..', 'node_modules', ...pkg.split('/'))), 'dist');
  const out: { pkg: string; file: string; line: number }[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.mjs')) readFileSync(p, 'utf8').split('\n').forEach((l, i) => { for (const _ of l.matchAll(/password\??\.hash\(/g)) out.push({ pkg, file: relative(base, p), line: i + 1 }); });
    }
  };
  walk(base);
  return out;
}
const key = (s: { pkg: string; file: string; line: number }) => `${s.pkg}|${s.file}|${s.line}`;
function siteFaults(sites: ReturnType<typeof hashSites>, rows: Row[], setPaths: ReadonlySet<string>, routes: Record<string, unknown>): string[] {
  const out: string[] = [];
  const have = new Set(rows.map(key));
  const want = new Set(sites.map(key));
  for (const s of sites) if (!have.has(key(s))) out.push(`unclassified ${key(s)}`);
  for (const r of rows) {
    if (!want.has(key(r))) out.push(`stale ${key(r)}`);
    if (r.class === 'not-loaded') { if (!NOT_LOADED.test(r.file)) out.push(`${key(r)}: this file is not in an unloaded plugin`); }
    else if (NOT_LOADED.test(r.file)) out.push(`${key(r)}: an unloaded plugin's site must be not-loaded`);
    else if (!r.route) out.push(`${key(r)}: no route`);
    else if (r.class === 'timing' && setPaths.has(r.route)) out.push(`${key(r)}: a timing site on a checked path`);
    else if (r.class === 'server-only' && r.route in routes) out.push(`${key(r)}: ${r.route} is mounted, so it is not server-only`);
  }
  const setRoutes = [...new Set(rows.filter((r) => r.class === 'set').map((r) => r.route!))].sort();
  if (JSON.stringify(setRoutes) !== JSON.stringify([...setPaths].sort())) out.push(`SET_PATHS mismatch: rows classed set name ${setRoutes.join()}, SET_PATHS is ${[...setPaths].sort().join()}`);
  return out;
}

describe('R1.4c, P7: every password.hash( site in better-auth and the passkey plugin is reviewed', () => {
  const real = () => [...hashSites('better-auth'), ...hashSites('@better-auth/passkey')];
  // The file also holds the verify and check sites (POLY-170, below); the rows with no `call` are the hash sites.
  const rows = () => (JSON.parse(readFileSync(join(HERE, 'common-password-sites.json'), 'utf8')) as (Row & { call?: string })[]).filter((r) => !r.call);
  it('every site has a row, no row is stale, each obeys its class, and the set routes equal SET_PATHS  [red if: a library bump adds or moves a set path, or a path leaves the checked set]', () => {
    expect(real().length).toBeGreaterThanOrEqual(8);
    expect(siteFaults(real(), rows(), SET_PATHS, AUTH_ROUTES)).toEqual([]);
  });
  it('the check fails on a new site, a moved site, a path missing from SET_PATHS and a set site called timing  [red if: any of the four rules is not enforced]', () => {
    const r = rows();
    expect(siteFaults([...real(), { pkg: 'better-auth', file: 'api/routes/new.mjs', line: 1 }], r, SET_PATHS, AUTH_ROUTES).join('\n')).toMatch(/unclassified/);
    expect(siteFaults(real(), r.map((x, i) => (i === 0 ? { ...x, line: x.line + 1 } : x)), SET_PATHS, AUTH_ROUTES).join('\n')).toMatch(/stale/);
    expect(siteFaults(real(), r, new Set([...SET_PATHS].filter((p) => p !== '/reset-password')), AUTH_ROUTES).join('\n')).toMatch(/SET_PATHS mismatch/);
    expect(siteFaults(real(), r.map((x) => (x.route === '/change-password' ? { ...x, class: 'timing' as const } : x)), SET_PATHS, AUTH_ROUTES).join('\n')).toMatch(/timing site on a checked path/);
  });
});

// ---- POLY-170 R4.3 (seceng H2): every site that runs scrypt is known, and reaches it only through the limiter ---------------------------------
// A site reaches scrypt by ctx.context.password.hash / .verify, directly or through checkPassword / validatePassword; authOptions installs
// the limiter's two functions there (hash-limit.ts). tests/db/auth-hash-busy.test.ts drives every route marked hashes: true.
const CALLS = { hash: /password\??\.hash\(/g, verify: /password\??\.verify\(/g, checkPassword: /\bcheckPassword\(/g, validatePassword: /\bvalidatePassword\(/g } as const;
type Call = keyof typeof CALLS;
type ScryptSite = { pkg: string; file: string; line: number; call: Call };
type ScryptRow = Omit<ScryptSite, 'call'> & { call?: Call; class: string; route?: string };
type Marks = Record<string, { class: string; hashes?: true }>;
function scryptSites(pkg: string): ScryptSite[] {
  const base = join(realpathSync(join(HERE, '..', 'node_modules', ...pkg.split('/'))), 'dist');
  const out: ScryptSite[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.mjs'))
        readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
          for (const call of Object.keys(CALLS) as Call[]) for (const _ of l.matchAll(CALLS[call])) out.push({ pkg, file: relative(base, p), line: i + 1, call });
        });
    }
  };
  walk(base);
  return out;
}
const scryptKey = (s: ScryptSite | ScryptRow) => `${s.pkg}|${s.file}|${s.line}|${s.call ?? 'hash'}`;
/** A row with no `call` is a hash site, classed for POLY-168 above. The other calls are: limited, blocked, helper or not-loaded. */
function scryptFaults(sites: ScryptSite[], rows: ScryptRow[], routes: Marks): string[] {
  const out: string[] = [];
  const have = new Set(rows.map(scryptKey));
  const want = new Set(sites.map(scryptKey));
  for (const k of want) if (!have.has(k)) out.push(`unclassified ${k}`);
  for (const r of rows) {
    const k = scryptKey(r);
    if (!want.has(k)) out.push(`stale ${k}`);
    if (r.class === 'not-loaded' || NOT_LOADED.test(r.file)) {
      if (r.class !== 'not-loaded' || !NOT_LOADED.test(r.file)) out.push(`${k}: not-loaded and an unloaded plugin's file go together`);
    } else if (r.class === 'helper') {
      if (r.file !== 'utils/password.mjs') out.push(`${k}: only the library's own password helpers are helpers`);
    } else if (r.class === 'server-only') {
      if (r.route! in routes) out.push(`${k}: ${r.route} is mounted, so it is not server-only`);
    } else if (r.class === 'blocked') {
      if (routes[r.route!]?.class !== 'blocked') out.push(`${k}: ${r.route} is not blocked`);
    } else if (!['limited', 'set', 'timing'].includes(r.class)) out.push(`${k}: unknown class ${r.class}`);
    else if (routes[r.route!]?.hashes !== true) out.push(`${k}: ${r.route} reaches scrypt and is not marked hashes: true`);
  }
  return out;
}

describe('POLY-170 H2(a): every password hash, verify and check site in the library is classified against the route marks', () => {
  const real = () => [...scryptSites('better-auth'), ...scryptSites('@better-auth/passkey')];
  const rows = () => JSON.parse(readFileSync(join(HERE, 'common-password-sites.json'), 'utf8')) as ScryptRow[];
  it('every site has a row, no row is stale, and every reachable one names a route marked hashes: true  [red if: a library bump adds a scrypt path, or a reachable route is unmarked]', () => {
    for (const call of Object.keys(CALLS)) expect(real().filter((s) => s.call === call).length, `the scan sees ${call}`).toBeGreaterThanOrEqual(2);
    expect(scryptFaults(real(), rows(), AUTH_ROUTES as Marks)).toEqual([]);
  });
  it('the check fails on a new site of each form, a stale row, an unmarked route and a blocked route that is opened  [red if: any rule is not enforced]', () => {
    const marks = AUTH_ROUTES as Marks;
    for (const call of Object.keys(CALLS) as Call[])
      expect(scryptFaults([...real(), { pkg: 'better-auth', file: 'api/routes/new.mjs', line: 1, call }], rows(), marks).join('\n'), call).toContain(`unclassified better-auth|api/routes/new.mjs|1|${call}`);
    expect(scryptFaults(real().slice(1), rows(), marks).join('\n')).toMatch(/stale/);
    const { hashes: _, ...unmarked } = marks['/two-factor/disable']!;
    expect(scryptFaults(real(), rows(), { ...marks, '/two-factor/disable': unmarked }).join('\n')).toMatch(/\/two-factor\/disable reaches scrypt and is not marked/);
    expect(scryptFaults(real(), rows(), { ...marks, '/delete-user': { class: 'open' } }).join('\n')).toMatch(/\/delete-user is not blocked/);
  });
});

/** The ways a source can reach scrypt without ctx.context.password: node's own, or the library's hash functions. */
const DIRECT: [string, RegExp][] = [
  ['node scrypt', /\bscrypt(Sync)?\b(?=[^;]*?\bfrom\s*['"](node:)?crypto['"])|\bscrypt(Sync)?\s*\(/],
  ['better-auth/crypto hash functions', /\b(import|export)\b[^;'"]*?(\b(hashPassword|verifyPassword)\b|\*)[^;'"]*?\bfrom\s*['"]better-auth\/crypto['"]/],
  ['@better-auth/utils/password', /['"]@better-auth\/utils\/password(\.node)?['"]/],
  ['a runtime import of better-auth/crypto', /\b(import|require)\s*\(\s*['"]better-auth\/crypto['"]\s*\)/],
];
const directScrypt = (files: Record<string, string>) => Object.entries(files).filter(([, text]) => DIRECT.some(([, re]) => re.test(stripComments(text)))).map(([f]) => f);
const LIMITER = 'packages/auth/src/hash-limit.ts';

describe('POLY-170 H2(b): only hash-limit.ts imports scrypt or the library hash functions', () => {
  it('the scanner sees each form, and passes a comment and the other crypto helpers  [red if: a form is missed, so the scan below proves nothing]', () => {
    const faulty = {
      named: "import { scrypt } from 'node:crypto';",
      aliased: "import { randomBytes, scryptSync as s } from 'crypto';",
      namespaced: "import * as c from 'node:crypto';\nc.scrypt(pw, salt, 64, cb);",
      libraryHash: "import { hashPassword } from 'better-auth/crypto';",
      libraryVerify: "import {\n  symmetricDecrypt,\n  verifyPassword as check,\n} from 'better-auth/crypto';",
      star: "export * from 'better-auth/crypto';",
      utils: "import { verifyPassword } from '@better-auth/utils/password';",
      utilsNode: "const p = await import('@better-auth/utils/password.node');",
      dynamic: "const c = await import('better-auth/crypto');",
      behindAGlob: "// serves /api/auth/*\nimport { scrypt } from 'node:crypto';\n/* a later block */",
    };
    expect(directScrypt(faulty)).toEqual(Object.keys(faulty));
    expect(directScrypt({ fine: "import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';\nimport { randomBytes } from 'node:crypto';", comment: "// import { scrypt } from 'node:crypto'\n/* scryptSync( */" })).toEqual([]);
  });
  it('no source in packages/**, apps/**, scripts/** or bin/** (tests excluded) does so, and hash-limit.ts does  [red if: a second place can run scrypt outside the cap]', () => {
    const bin = Object.fromEntries(readdirSync(join(ROOT, 'bin'), { withFileTypes: true }).filter((n) => n.isFile()).map((n) => [`bin/${n.name}`, readFileSync(join(ROOT, 'bin', n.name), 'utf8')]));
    const files = { ...sources(join(ROOT, 'packages')), ...sources(join(ROOT, 'apps')), ...sources(join(ROOT, 'scripts')), ...bin };
    expect(Object.keys(files)).toEqual(expect.arrayContaining([LIMITER, 'packages/auth/src/reauth.ts', 'bin/polycarpic']));
    expect(directScrypt(files)).toEqual([LIMITER]);
  });
});
