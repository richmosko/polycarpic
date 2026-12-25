// POLY-224 (ninth criterion; ruling Addendum 19) -- .github/workflows/pdf.yml: the doc PDFs are rendered in CI, on dispatch and on a push that
// touches a render input, with a read-only token. Structure pins, plus a behaviour test: every `run:` body from the first step that receives the
// `docs` input up to the upload runs here under bash against a stub scripts/export-pdf.sh.
// Every fault below is also planted on a COPY of the workflow, so a pin that could not fail would show.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ROOT, node, steps, wfPath, wfText, type Step, type Workflow } from './helpers.ts';

const DOCS = ['PRD', 'ARCH', 'SECURITY', 'INFRA', 'DESIGN'];
const text = wfText('pdf.yml');
const load = (): Workflow => {
  if (text === '') throw new Error('.github/workflows/pdf.yml does not exist');
  return parse(text) as Workflow;
};
const all = (w: Workflow): Step[] => Object.values(w.jobs).flatMap(steps);
const pushOf = (w: Workflow) => (w.on?.push ?? {}) as { branches?: string[]; paths?: string[] };
const RULED_INPUTS = [
  'docs/*/index.html', 'docs/_assets/**', 'docs/DESIGN/tokens.css', 'docs/DESIGN/styled-screens/thumbs/**', 'scripts/export-pdf.sh',
  'scripts/print-pdf.mjs', 'scripts/serve-docs.py', 'tools/pdf/**', '.github/workflows/pdf.yml',
];
/** GitHub's path filter: `**` crosses folders, `*` does not. */
const glob = (g: string) => new RegExp(`^${g.split('**').map((p) => p.split('*').map((q) => q.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*')}$`);
const covered = (paths: string[], file: string) => paths.some((g) => glob(g).test(file));
const readsInput = (s: Step) => Object.values(s.env ?? {}).some((v) => /inputs\.docs\b/.test(String(v)));

/** Every shape fault in a parsed workflow; empty when it is as ruled. */
function faults(w: Workflow): string[] {
  const out: string[] = [];
  const src = JSON.stringify(w);
  if (JSON.stringify(Object.keys(w.on ?? {}).sort()) !== '["push","workflow_dispatch"]') out.push('trigger');
  const push = pushOf(w);
  if (JSON.stringify(Object.keys(push).sort()) !== '["branches","paths"]' || JSON.stringify(push.branches) !== '["**"]') out.push('push filter');
  if (RULED_INPUTS.some((g) => !(push.paths ?? []).includes(g))) out.push('render inputs');
  if (DOCS.some((d) => covered(push.paths ?? [], `docs/${d}/${d}.pdf`)) || (push.paths ?? []).some((g) => g.startsWith('!'))) out.push('a PDF starts a run');
  if (!/github\.ref\b/.test(String(w.concurrency?.group ?? ''))) out.push('concurrency');
  const inputs = (w.on?.workflow_dispatch as { inputs?: Record<string, unknown> } | null)?.inputs ?? {};
  if (JSON.stringify(Object.keys(inputs)) !== '["docs"]') out.push('inputs');
  if (JSON.stringify(w.permissions) !== '{"contents":"read"}') out.push('permissions');
  for (const j of Object.values(w.jobs)) {
    if (j.permissions !== undefined && JSON.stringify(j.permissions) !== '{"contents":"read"}') out.push('job permissions');
    if (!(Number(j['timeout-minutes']) > 0 && Number(j['timeout-minutes']) <= 30)) out.push('timeout');
  }
  if (Object.values(w.jobs).some((j) => 'environment' in j)) out.push('environment');
  if (/secrets\s*[.[]|"secrets":|github\.token|GITHUB_TOKEN|GH_TOKEN/.test(src)) out.push('token');
  if (/continue-on-error|\|\|\s*true\b/.test(src)) out.push('swallowed failure');
  if (/actions\/cache|"cache":/.test(src)) out.push('cache');
  const runs = all(w).map((s) => s.run ?? '').join('\n');
  if (/\bgit\s+(\S+\s+)*?(push|commit)\b|\bgh\s/.test(runs)) out.push('writes back');
  if (/\$\{\{/.test(runs)) out.push('expression in a run body');
  const exprs = all(w).flatMap((s) => Object.values(s.env ?? {})).flatMap((v) => String(v).match(/\$\{\{.*?\}\}/g) ?? []);
  if (exprs.some((e) => !/^\$\{\{\s*(inputs\.docs|github\.event_name|runner\.temp)\s*\}\}$/.test(e))) out.push('event data in env');
  const npm = runs.split('\n').filter((l) => /\b(npm|npx|pnpm|yarn|corepack)\b/.test(l) && !/^\s*#/.test(l));
  if (npm.length !== 1 || !/\bnpm ci --ignore-scripts\b/.test(npm[0]!) || /[;&|].*\b(npm|npx|pnpm|yarn)\b.*\b(npm|npx|pnpm|yarn)\b/.test(npm[0]!)) out.push('npm');
  if (!/node_modules\/\.bin\/puppeteer browsers install chrome-headless-shell\b(?!@)/.test(runs)) out.push('browser');
  const checkouts = all(w).filter((s) => s.uses?.startsWith('actions/checkout@'));
  if (checkouts.length === 0) out.push('no checkout');
  for (const c of checkouts) {
    if (c.with?.['persist-credentials'] !== false) out.push('persisted credentials');
    if (c.with?.ref !== undefined || c.with?.repository !== undefined) out.push('checkout of another ref');
  }
  const ups = all(w).filter((s) => s.uses?.startsWith('actions/upload-artifact@'));
  if (ups.length !== 1 || ups[0]!.with?.name !== 'pdf' || ups[0]!.with?.['if-no-files-found'] !== 'error'
    || !(Number(ups[0]!.with?.['retention-days']) >= 1 && Number(ups[0]!.with?.['retention-days']) <= 7)) out.push('upload');
  if (!all(w).some((s) => readsInput(s) && /scripts\/export-pdf\.sh/.test(s.run ?? ''))) out.push('render');
  return out;
}

describe('pdf.yml shape (POLY-224)', () => {
  it('exists and is exactly the ruled shape', () => {
    expect(existsSync(wfPath('pdf.yml')), '.github/workflows/pdf.yml exists').toBe(true);
    expect(faults(load())).toEqual([]);
  });
  it('every action is pinned by full sha with its version', () => {
    load();
    const r = node('check-pins.mjs', { args: [wfPath('pdf.yml')] });
    expect(r.code, r.stdout + r.stderr).toBe(0);
  });

  const up = (w: Workflow) => all(w).find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
  const co = (w: Workflow) => all(w).find((s) => s.uses?.startsWith('actions/checkout@'))!;
  const job = (w: Workflow) => Object.values(w.jobs)[0]!;
  const add = (w: Workflow, s: Step) => { job(w).steps!.push(s); };
  const plants: [string, string, (w: Workflow) => void][] = [
    ['a workflow_run trigger', 'trigger', (w) => { w.on.workflow_run = {}; }],
    ['a push to tags', 'push filter', (w) => { (w.on.push as Record<string, unknown>).tags = ['*']; }],
    ['a push with no branch filter (a tag push then starts a run)', 'push filter', (w) => { delete pushOf(w).branches; }],
    ['a dropped render input', 'render inputs', (w) => { pushOf(w).paths = pushOf(w).paths!.filter((p) => p !== 'tools/pdf/**'); }],
    ['a path that takes in the PDFs', 'a PDF starts a run', (w) => { pushOf(w).paths!.push('docs/**'); }],
    ['no concurrency per ref', 'concurrency', (w) => { w.concurrency = { group: 'pdf' }; }],
    ['a deploy environment', 'environment', (w) => { (job(w) as Record<string, unknown>).environment = 'prod'; }],
    ['the branch name in env', 'event data in env', (w) => { add(w, { run: 'x', env: { A: '${{ github.ref_name }}' } }); }],
    ['the commit message in env', 'event data in env', (w) => { add(w, { run: 'x', env: { A: '${{ github.event.head_commit.message }}' } }); }],
    ['npx', 'npm', (w) => { add(w, { run: 'npx -y x' }); }],
    ['npm ci with install scripts', 'npm', (w) => { for (const s of steps(job(w))) if (s.run) s.run = s.run.replace(' --ignore-scripts', ''); }],
    ['a browser that the lockfile does not fix', 'browser', (w) => { for (const s of steps(job(w))) if (s.run) s.run = s.run.replace('install chrome-headless-shell', 'install chrome-headless-shell@latest'); }],
    ['a long retention', 'upload', (w) => { up(w).with!['retention-days'] = 90; }],
    ['a pull_request_target trigger', 'trigger', (w) => { w.on.pull_request_target = {}; }],
    ['a second input', 'inputs', (w) => { (w.on.workflow_dispatch as { inputs: Record<string, unknown> }).inputs.ref = {}; }],
    ['contents: write', 'permissions', (w) => { w.permissions = { contents: 'write' }; }],
    ['one more read scope', 'permissions', (w) => { w.permissions = { contents: 'read', actions: 'read' }; }],
    ['no permissions key', 'permissions', (w) => { delete w.permissions; }],
    ['a job that widens the token', 'job permissions', (w) => { job(w).permissions = { contents: 'write' }; }],
    ['no job timeout', 'timeout', (w) => { delete job(w)['timeout-minutes']; }],
    ['a secret', 'token', (w) => { add(w, { uses: 'x', with: { token: '${{ secrets.X }}' } }); }],
    ['the job token passed to an action', 'token', (w) => { add(w, { uses: 'x', with: { token: '${{ github.token }}' } }); }],
    ['a swallowed failure', 'swallowed failure', (w) => { add(w, { run: 'x || true' }); }],
    ['a cache', 'cache', (w) => { add(w, { uses: 'actions/cache@x' }); }],
    ['git push', 'writes back', (w) => { add(w, { run: 'git push origin HEAD' }); }],
    ['git -c ... commit', 'writes back', (w) => { add(w, { run: 'git -c user.name=x commit -m x' }); }],
    ['an input in a run body', 'expression in a run body', (w) => { add(w, { run: 'echo ${{ inputs.docs }}' }); }],
    ['checkout keeps its credentials', 'persisted credentials', (w) => { delete co(w).with!['persist-credentials']; }],
    ['checkout of a named ref', 'checkout of another ref', (w) => { co(w).with!.ref = 'main'; }],
    ['another artifact name', 'upload', (w) => { up(w).with!.name = 'pdfs'; }],
    ['an empty upload passes', 'upload', (w) => { up(w).with!['if-no-files-found'] = 'warn'; }],
    ['a second artifact', 'upload', (w) => { add(w, structuredClone(up(w))); }],
  ];
  for (const [what, fault, plant] of plants) it(`finds ${what}  [plant on a copy]`, () => {
    const w = structuredClone(load());
    plant(w);
    expect(faults(w)).toEqual([fault]);
  });
});

describe('pdf.yml: the input list (POLY-224, Addendum 19 items 6 and 7)', () => {
  it('scripts/pdf-fetch.sh checks the same list that starts a run  [red if: one list changes alone]', () => {
    const f = join(ROOT, 'scripts', 'pdf-fetch.sh');
    expect(existsSync(f), 'scripts/pdf-fetch.sh exists').toBe(true);
    const body = /^(?:readonly |declare -r(?:a)? )?RENDER_INPUTS=\(([^)]*)\)/m.exec(readFileSync(f, 'utf8'))?.[1] ?? '';
    const list = [...body.matchAll(/'([^']+)'|"([^"$`]+)"/g)].map((m) => m[1] ?? m[2]!);
    expect(list.length).toBeGreaterThan(0);
    expect([...list].sort()).toEqual([...(pushOf(load()).paths ?? [])].sort());
  });
  it('every local file the five pages load is on it  [red if: a page loads a file from elsewhere]', () => {
    const paths = pushOf(load()).paths ?? [];
    const loads = DOCS.flatMap((d) => {
      const html = readFileSync(join(ROOT, 'docs', d, 'index.html'), 'utf8');
      return [...html.matchAll(/<(?:link|script|img|iframe|source|object|embed)\b[^>]*?\s(?:src|href|data)="([^"#?]+)/g)].map((m) => m[1]!)
        .filter((u) => !/^(?:[a-z]+:|\/\/)/i.test(u)).map((u) => posix.join('docs', d, u));
    });
    expect(loads.length).toBeGreaterThan(DOCS.length);
    expect([...new Set(loads)].filter((f) => !covered(paths, f))).toEqual([]);
  });
});

describe('pdf.yml: the names meet the fixed set before the render, and only the asked PDFs are staged (POLY-224)', () => {
  const dirs: string[] = [];
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

  /** Run, in order, each run body from the first step that receives the input to the upload; stop at the first failure, as a job does. */
  function start(event: 'push' | 'workflow_dispatch', input: string) {
    const jobSteps = Object.values(load().jobs).map(steps).find((l) => l.some(readsInput)) ?? [];
    const first = jobSteps.findIndex(readsInput);
    expect(first, 'a step receives inputs.docs through env').toBeGreaterThanOrEqual(0);
    const upload = jobSteps.findIndex((s) => s.uses?.startsWith('actions/upload-artifact@'));
    expect(upload, 'the upload follows').toBeGreaterThan(first);
    const d = mkdtempSync(join(tmpdir(), 'pdf-wf-'));
    dirs.push(d);
    mkdirSync(join(d, 'scripts'));
    for (const n of DOCS) { mkdirSync(join(d, 'docs', n), { recursive: true }); writeFileSync(join(d, 'docs', n, `${n}.pdf`), 'tracked'); }
    const log = join(d, 'render.log');
    writeFileSync(join(d, 'scripts', 'export-pdf.sh'), [
      '#!/usr/bin/env bash', `printf 'call %s\\n' "$#" >> '${log}'`,
      'for n in "$@"; do', `  printf 'arg %s\\n' "$n" >> '${log}'`, '  printf "rendered" > "docs/$n/$n.pdf"', 'done', ''].join('\n'));
    chmodSync(join(d, 'scripts', 'export-pdf.sh'), 0o755);
    const fill = (v: unknown) => String(v).replace(/\$\{\{\s*([\w.]+)\s*\}\}/g, (e, k: string) => {
      const known: Record<string, string> = { 'inputs.docs': input, 'github.event_name': event, 'runner.temp': d };
      if (!(k in known)) throw new Error(`this test does not know ${e}`);
      return known[k]!;
    });
    let code: number | null = 0;
    let out = '';
    for (const s of jobSteps.slice(first, upload).filter((x) => x.run)) {
      const env = Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, fill(v)]));
      const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', s.run!], {
        cwd: d, encoding: 'utf8', timeout: 20_000,
        env: { PATH: process.env.PATH ?? '', HOME: d, TMPDIR: d, CHROME: '/usr/bin/true', RUNNER_TEMP: d, GITHUB_ENV: join(d, 'env'), GITHUB_OUTPUT: join(d, 'out'), GITHUB_STEP_SUMMARY: join(d, 'sum'), ...env },
      });
      code = r.status;
      out += r.stdout + r.stderr;
      if (code !== 0) break;
    }
    const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    const folder = fill(jobSteps[upload]!.with?.path).trim();
    const staged = existsSync(folder) ? readdirSync(folder).sort().map((f) => [f, readFileSync(join(folder, f), 'utf8')]) : [];
    return { code, out, staged, calls: lines.filter((l) => l.startsWith('call ')).length, args: lines.filter((l) => l.startsWith('arg ')).map((l) => l.slice(4)), dir: d };
  }
  const flat = (names: string[]) => names.map((n) => [`${n}.pdf`, 'rendered']).sort();

  for (const input of ['PRD', 'ARCH SECURITY', DOCS.join(' ')]) it(`a dispatch renders and stages exactly: ${input}`, () => {
    const r = start('workflow_dispatch', input);
    expect(r.code, r.out).toBe(0);
    expect(r.args).toEqual(input.split(' '));
    expect(r.staged).toEqual(flat(input.split(' ')));
  });
  it('a push renders and stages all five', () => {
    const r = start('push', '');
    expect(r.code, r.out).toBe(0);
    expect([...r.args].sort()).toEqual([...DOCS].sort());
    expect(r.staged).toEqual(flat(DOCS));
  });

  const hostile = ['', ' ', 'README', 'prd', 'PRD README', '../PRD', 'PRD/../ARCH', '--help', 'PRD;touch pwned', '$(touch pwned)', '`touch pwned`', '*', 'PRD\nREADME', 'PRDX', 'XPRD'];
  for (const input of hostile) it(`a dispatch of ${JSON.stringify(input)} is refused before the render  [red if: the set is not checked, or checked after the render]`, () => {
    const r = start('workflow_dispatch', input);
    expect(r.code, r.out).not.toBe(0);
    expect(r.out).toMatch(/PRD ARCH SECURITY INFRA DESIGN/); // the refusal names the fixed set, so another failure does not pass for it
    expect(r.calls).toBe(0);
    expect(r.staged).toEqual([]);
    expect(existsSync(join(r.dir, 'pwned'))).toBe(false);
  });
});

describe('tools/pdf: mermaid-cli and its browser come from a lockfile (POLY-224, Addendum 19 item 3)', () => {
  const json = (f: string) => {
    const p = join(ROOT, 'tools', 'pdf', f);
    if (!existsSync(p)) throw new Error(`tools/pdf/${f} does not exist`);
    return JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>;
  };
  type Entry = { version?: string; resolved?: string; integrity?: string; link?: boolean };
  const lockFaults = (lock: Record<string, Entry>) => Object.entries(lock).filter(([k]) => k !== '')
    .filter(([, e]) => e.link || !/^https:\/\/registry\.npmjs\.org\//.test(e.resolved ?? '') || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(e.integrity ?? '')).map(([k]) => k);
  it('package.json names exactly mermaid-cli and puppeteer, at exact versions, with no scripts', () => {
    const p = json('package.json') as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: unknown };
    const deps = { ...p.dependencies, ...p.devDependencies };
    expect(Object.keys(deps).sort()).toEqual(['@mermaid-js/mermaid-cli', 'puppeteer']);
    for (const [n, v] of Object.entries(deps)) expect(v, n).toMatch(/^\d+\.\d+\.\d+$/);
    expect(p.scripts).toBeUndefined();
  });
  it('the lockfile agrees, and each entry has a sha512 and an npm registry URL', () => {
    const lock = json('package-lock.json') as { packages: Record<string, Entry & { dependencies?: Record<string, string> }> };
    const p = json('package.json') as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    for (const [n, v] of Object.entries({ ...p.dependencies, ...p.devDependencies })) expect(lock.packages[`node_modules/${n}`]?.version, n).toBe(v);
    expect(lockFaults(lock.packages)).toEqual([]);
  });
  /** Faults in the one Mermaid the export may use: the version and hash that scripts/vendor-mermaid.sh vendors for the pages. */
  const mermaidFaults = (pkg: { overrides?: unknown }, lock: Record<string, Entry>, script: string): string[] => {
    const v = /^MERMAID_VERSION="\$\{MERMAID_VERSION:-(\d+\.\d+\.\d+)\}"$/m.exec(script)?.[1];
    const h = /^MERMAID_INTEGRITY="\$\{MERMAID_INTEGRITY:-(sha512-[A-Za-z0-9+/=]+)\}"$/m.exec(script)?.[1];
    if (!v || !h) return ['vendor-mermaid.sh'];
    const found = Object.entries(lock).filter(([k]) => k.split('node_modules/').at(-1) === 'mermaid').map(([, e]) => e);
    const out: string[] = [];
    if (JSON.stringify(pkg.overrides) !== JSON.stringify({ mermaid: v })) out.push('override');
    if (found.length !== 1) out.push('count');
    if (found.some((e) => e.version !== v)) out.push('version');
    if (found.some((e) => e.integrity !== h)) out.push('integrity');
    return out;
  };
  it('mermaid is the one the pages vendor: one copy, same version, same hash, exact override  [red if: either side moves alone]', () => {
    const lock = json('package-lock.json') as { packages: Record<string, Entry> };
    expect(mermaidFaults(json('package.json'), lock.packages, readFileSync(join(ROOT, 'scripts', 'vendor-mermaid.sh'), 'utf8'))).toEqual([]);
  });
  it('finds a range override, a second copy, another version, another hash, no copy  [plants on a small lock]', () => {
    const script = 'MERMAID_VERSION="${MERMAID_VERSION:-1.2.3}"\nMERMAID_INTEGRITY="${MERMAID_INTEGRITY:-sha512-x}"\n';
    const ok = { version: '1.2.3', integrity: 'sha512-x' };
    const K = 'node_modules/mermaid';
    const o = { overrides: { mermaid: '1.2.3' } };
    expect(mermaidFaults(o, { [K]: ok, 'node_modules/@mermaid-js/parser': { version: '9.9.9' } }, script)).toEqual([]);
    expect(mermaidFaults({ overrides: { mermaid: '^1.2.3' } }, { [K]: ok }, script)).toEqual(['override']);
    expect(mermaidFaults({}, { [K]: ok }, script)).toEqual(['override']);
    expect(mermaidFaults(o, { [K]: ok, [`node_modules/a/${K}`]: ok }, script)).toEqual(['count']);
    expect(mermaidFaults(o, { [K]: { ...ok, version: '1.2.4' } }, script)).toEqual(['version']);
    expect(mermaidFaults(o, { [K]: { ...ok, integrity: 'sha512-y' } }, script)).toEqual(['integrity']);
    expect(mermaidFaults(o, {}, script)).toEqual(['count']);
    expect(mermaidFaults(o, { [K]: ok }, '')).toEqual(['vendor-mermaid.sh']);
  });
  it('finds an entry with no hash, a sha1 hash, another host, a git source, a link  [plants on an entry]', () => {
    const good: Entry = { resolved: 'https://registry.npmjs.org/x/-/x-1.0.0.tgz', integrity: `sha512-${'A'.repeat(86)}==` };
    expect(lockFaults({ '': {}, a: good })).toEqual([]);
    const bad: Entry[] = [{ resolved: good.resolved }, { ...good, integrity: 'sha1-AAAA' }, { ...good, resolved: 'https://registry.npmjs.org.evil.x/x.tgz' }, { ...good, resolved: 'git+ssh://git@github.com/x/x.git#1' }, { ...good, link: true }];
    for (const e of bad) expect(lockFaults({ a: e }), JSON.stringify(e)).toEqual(['a']);
  });
});
