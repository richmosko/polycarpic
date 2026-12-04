// POLY-186 criteria 1-3 -- form (c) of seceng's ruling (process/cairn/reviews/POLY-186/security-read.md):
//   * the privileged release jobs (any job holding packages/id-token/attestations: write) call no infra/ci script mode that runs
//     node, pnpm, npm, npx or corepack on the runner -- read from the SCRIPTS those jobs call (followed through nested calls), not
//     from workflow text alone (that gap is how POLY-186's fault passed the POLY-100 pin test);
//   * a step that calls a mode which does need installed packages sits after an install step in the same job;
//   * every `image.sh check` gets EXPECTED_ROUTES through `env:` from a job or step output, never a literal;
//   * `image.sh check` refuses a missing, empty, non-numeric, zero or leading-zero EXPECTED_ROUTES by name (no container: a stub docker).
// The need is DERIVED from each script (a .mjs always runs node; a .sh arm runs it at command position). Runs alone:
//   pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/shared-script-setup.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ROOT, ci, steps, wfPath, type Job, type Workflow } from './helpers.ts';

const imageSh = readFileSync(ci('image.sh'), 'utf8');

/** One mode's `case` arm: from `  <mode>)` to the next top-level arm; the whole script when it has no arms. */
const arm = (script: string, mode: string | undefined): string => {
  if (!/^\s*case\b/m.test(script)) return script;
  const m = new RegExp(`^  ${mode ?? '-'}\\)\\n([\\s\\S]*?)(?=^  [a-z*-]+\\)|^esac)`, 'm').exec(script);
  return m?.[1] ?? '';
};
const HOST = /(?:^|[;&|(]|\$\()\s*(?:node|pnpm|npm|npx|corepack)\b/;
/** Host-side runner tools in a shell body: command position only, comments dropped, so `--entrypoint node` and quoted lists do not count. */
const runsHostTool = (body: string): boolean =>
  body.split('\n').some((l) => !/^\s*#/.test(l) && HOST.test(l));
/** Imports of installed packages or of repository package source (bare specifier, or a path into packages/ or apps/); node: builtins and sibling files do not count. */
const importsPackages = (text: string): boolean =>
  [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)].some(([, sp]) => !sp!.startsWith('node:') && (!/^\.{0,2}\//.test(sp!) || /(^|\/)(packages|apps)\//.test(sp!)));
const callRe = /infra\/ci\/([\w.-]+)(?:[ \t]+([a-z][a-z-]*))?/g;

/** Every infra/ci call (script + mode) reachable from a shell body, followed through nested calls, with the tool-running ones flagged. */
function hostCalls(body: string, scriptOf: (f: string) => string | undefined, pkgOnly = false, seen = new Set<string>()): string[] {
  const out: string[] = [];
  for (const m of body.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').matchAll(callRe)) {
    const [, file, mode] = m as unknown as [string, string, string | undefined];
    const key = `${file} ${mode ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (file.endsWith('.mjs') || file.endsWith('.js')) {
      if (!pkgOnly || importsPackages(scriptOf(file) ?? '')) out.push(key.trim());
      continue;
    }
    const src = scriptOf(file);
    if (src === undefined) continue;
    const a = arm(src, mode);
    if (runsHostTool(a) && (!pkgOnly || importsPackages(a))) out.push(key.trim());
    out.push(...hostCalls(a, scriptOf, pkgOnly, seen));
  }
  return out;
}
const realScript = (f: string) => (existsSync(ci(f)) ? readFileSync(ci(f), 'utf8') : undefined);

const WRITE = ['packages', 'id-token', 'attestations'];
const privileged = (j: Job) => WRITE.some((k) => j.permissions?.[k] === 'write');
const provides = (run: string) => /\bpnpm install\b[^\n]*--frozen-lockfile/.test(run);
const runOf = (j: Job) => steps(j).map((s) => s.run ?? '').join('\n');

/** Violations of: privileged jobs run no host tool through a script; a step calling a host-tool mode has an earlier install. */
function setupViolations(w: Workflow, scriptOf = realScript): string[] {
  const out: string[] = [];
  for (const [id, j] of Object.entries(w.jobs ?? {})) {
    if (privileged(j)) for (const c of hostCalls(runOf(j), scriptOf)) out.push(`${id}: privileged job calls infra/ci/${c}, which runs a host tool`);
    const ss = steps(j);
    ss.forEach((s, i) => {
      if (hostCalls(s.run ?? '', scriptOf, true).length > 0 && !privileged(j) && !ss.slice(0, i).some((p) => provides(p.run ?? '') && (p.if === undefined || p.if === s.if)))
        out.push(`${id}: step ${i + 1} calls a host-tool mode with no earlier install step`);
    });
  }
  return out;
}

const NUM = /^\$\{\{\s*(?:needs\.[\w-]+|steps\.[\w-]+)\.outputs\.[\w-]+\s*\}\}$/;
/** Violations: an `image.sh check` step whose env EXPECTED_ROUTES is missing, a literal, or not an output reference. */
function countViolations(w: Workflow): string[] {
  const out: string[] = [];
  for (const [id, j] of Object.entries(w.jobs ?? {}))
    for (const s of steps(j))
      if (/infra\/ci\/image\.sh\s+check\b/.test(s.run ?? '')) {
        const v = s.env?.EXPECTED_ROUTES;
        if (v === undefined) out.push(`${id}: image.sh check has no env EXPECTED_ROUTES`);
        else if (!NUM.test(String(v))) out.push(`${id}: EXPECTED_ROUTES is '${String(v)}', not a job/step output reference`);
        if (/\$\{\{/.test(s.run ?? '')) out.push(`${id}: a \${{ }} expression sits inside a run: body`);
      }
  return out;
}

const parsed = (t: string) => parse(t) as Workflow;
const fx = (o: { priv?: boolean; install?: boolean; installIf?: string; callIf?: string; call?: string; env?: string }) =>
  parsed(`
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    permissions: { contents: read${o.priv ? ', packages: write' : ''} }
    steps:
      - uses: actions/checkout@x
${o.install ? `      - ${o.installIf ? `if: ${o.installIf}\n        ` : ''}run: pnpm install --frozen-lockfile\n` : ''}      - ${o.callIf ? `if: ${o.callIf}\n        ` : ''}${o.env ? `env: { EXPECTED_ROUTES: "${o.env}" }\n        ` : ''}run: ${o.call ?? 'bash infra/ci/image.sh check "$IMAGE@$DIGEST"'}
`);
// A fixture script set: image.sh whose check runs host node (the pre-fix shape) and one that does not (the ruled shape).
const OLD = (f: string) => (f === 'image.sh' ? 'case "$1" in\n  check)\n    r="$(node --eval \"await import(\x27./packages/auth/src/route-policy.ts\x27)\")"\n    ;;\n  scan)\n    trivy image x\n    ;;\nesac\n' : undefined);
const NEW = (f: string) => (f === 'image.sh' ? 'case "$1" in\n  check)\n    docker run --entrypoint node x\n    ;;\n  scan)\n    trivy image x\n    ;;\nesac\n' : undefined);

describe('derivation (POLY-186): the need is read from the script', () => {
  it('real image.sh: check, scan and sbom run no host tool; a command-position node is seen  [red if: check still runs node on the runner]', () => {
    for (const m of ['check', 'scan', 'sbom']) expect(runsHostTool(arm(imageSh, m)), m).toBe(false);
    expect(runsHostTool('x="$(node --eval 1)"')).toBe(true);
    expect(runsHostTool('docker run --entrypoint node "$ref"')).toBe(false);
  });
  it('control: an old-shaped image.sh (host node in check) is seen as a host-tool call', () => {
    expect(hostCalls('bash infra/ci/image.sh check x', OLD)).toEqual(['image.sh check']);
    expect(hostCalls('bash infra/ci/image.sh scan x', OLD)).toEqual([]);
    expect(hostCalls('bash infra/ci/image.sh check x', NEW)).toEqual([]);
  });
});

describe('privileged jobs call no host-tool mode, read from the scripts (POLY-186 R1)', () => {
  it('control (positive): a privileged job calling a clean mode passes', () => expect(setupViolations(fx({ priv: true }), NEW)).toEqual([]));
  it('control (negative): a privileged job calling a host-node mode fails  [red if: the scripts are not read]', () =>
    expect(setupViolations(fx({ priv: true, install: true }), OLD)).toHaveLength(1));
  it('control (negative): a privileged job calling a .mjs fails', () =>
    expect(setupViolations(fx({ priv: true, call: 'node infra/ci/auth-route-count.mjs' }), NEW).length).toBeGreaterThan(0));
  for (const f of readdirSync(wfPath('')).filter((n) => /\.ya?ml$/.test(n)))
    it(`${f}: no privileged job calls a host-tool mode  [red if: build.yml's build job calls image.sh check while it runs node]`, () => {
      expect(setupViolations(parsed(readFileSync(wfPath(f), 'utf8'))).filter((v) => v.includes('privileged'))).toEqual([]);
    });
});

describe('a host-tool mode follows an install step (POLY-186 R3)', () => {
  it('control (positive): an unprivileged job with an install before the call passes', () =>
    expect(setupViolations(fx({ install: true }), OLD)).toEqual([]));
  it('control (negative): without the install it fails  [red if: a missing install is not seen]', () =>
    expect(setupViolations(fx({}), OLD)).toHaveLength(1));
  it('control (negative): an install after the call does not count', () => {
    const w = fx({ install: true });
    const s = w.jobs.build!.steps!;
    [s[1], s[2]] = [s[2]!, s[1]!];
    expect(setupViolations(w, OLD)).toHaveLength(1);
  });
  it('control (negative): an install gated by an `if:` the caller does not carry does not count  [red if: a narrower install gate is read as setup]', () =>
    expect(setupViolations(fx({ install: true, installIf: "needs.changes.outputs.image == 'true'" }), OLD)).toHaveLength(1));
  it('control (positive): an install with the identical `if:` as the caller counts', () =>
    expect(setupViolations(fx({ install: true, installIf: "x == 'true'", callIf: "x == 'true'" }), OLD)).toEqual([]));
  it('control (positive): an install with no `if:` counts when the caller has one', () =>
    expect(setupViolations(fx({ install: true, callIf: "x == 'true'" }), OLD)).toEqual([]));
  for (const f of readdirSync(wfPath('')).filter((n) => /\.ya?ml$/.test(n)))
    it(`${f}: every unprivileged step that calls a host-tool mode has an earlier install`, () => {
      expect(setupViolations(parsed(readFileSync(wfPath(f), 'utf8'))).filter((v) => !v.includes('privileged'))).toEqual([]);
    });
});

describe('image.sh check gets its count through env from an output (POLY-186 R2)', () => {
  it('control (positive): a step output reference passes', () =>
    expect(countViolations(fx({ env: '${{ needs.release-lint.outputs.routes }}' }))).toEqual([]));
  it('control (negative): a literal number fails  [red if: a number is kept in the workflow]', () =>
    expect(countViolations(fx({ env: '12' }))).toHaveLength(1));
  it('control (negative): a missing env fails', () => expect(countViolations(fx({}))).toHaveLength(1));
  for (const f of readdirSync(wfPath('')).filter((n) => /\.ya?ml$/.test(n)))
    it(`${f}: every image.sh check call passes EXPECTED_ROUTES from an output  [red if: env missing or a literal]`, () => {
      expect(countViolations(parsed(readFileSync(wfPath(f), 'utf8')))).toEqual([]);
    });
});

describe('image.sh check validates EXPECTED_ROUTES by name (POLY-186 R3, no container)', () => {
  const stub = mkdtempSync(join(tmpdir(), 'poly186-docker-'));
  const mark = join(stub, 'called');
  writeFileSync(join(stub, 'docker'), `#!/bin/sh\necho called >> "${mark}"\necho node\nexit 0\n`);
  chmodSync(join(stub, 'docker'), 0o755);
  const run = (v: string | undefined) => {
    if (existsSync(mark)) writeFileSync(mark, '');
    const env: Record<string, string> = { PATH: `${stub}:${process.env.PATH ?? ''}`, HOME: process.env.HOME ?? '' };
    if (v !== undefined) env.EXPECTED_ROUTES = v;
    const r = spawnSync('bash', [ci('image.sh'), 'check', 'img@sha256:0'], { cwd: ROOT, encoding: 'utf8', env });
    return { code: r.status, err: r.stderr, reached: existsSync(mark) && readFileSync(mark, 'utf8').length > 0 };
  };
  for (const [label, v] of [['unset', undefined], ['empty', ''], ['non-numeric', 'abc'], ['mixed', '1x'], ['zero', '0'], ['leading zero', '012']] as const)
    it(`refuses ${label} and names EXPECTED_ROUTES, before any docker call  [red if: it computes the count itself or is silent]`, () => {
      const r = run(v);
      expect(r.code).not.toBe(0);
      expect(r.err).toMatch(/EXPECTED_ROUTES/);
      expect(r.reached).toBe(false);
    });
  it('positive: a valid count passes the validation and reaches docker  [red if: a good value is refused]', () => {
    const r = run('12');
    expect(r.err).not.toMatch(/EXPECTED_ROUTES/);
    expect(r.reached).toBe(true);
  });
});
