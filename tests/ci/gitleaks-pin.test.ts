// POLY-143 seceng condition 6: the guard job's gitleaks step, its pin and .gitleaksignore are unchanged by this loop. A PIN ON EXISTING BEHAVIOUR:
// green on the tree from the start. The WHOLE step is compared as one exact object (name, env, run text, and no other key: no `if`, no
// `continue-on-error`, no `timeout`, no `shell`), so a tail like `|| true`, an added `--config`, `BASE="HEAD"` or a step-level `if:` all fail it.
// .gitleaksignore is pinned by sha256. Each mutation is asserted below on a COPY of ci.yml's text, never on ci.yml.
// A change to the step, the gitleaks version (the sha256 inside the run text) or .gitleaksignore needs seceng's review: update the expectation here only
// in the same change that seceng has reviewed.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ROOT, steps, wfText, type Step, type Workflow } from './helpers.ts';

const GITLEAKSIGNORE_SHA256 = 'a08a3535c61e7adf00ac376abf0c234b70b4a5ac2c9405dcee5566e7105212f4';

const EXPECTED_STEP: Step = {
  name: 'gitleaks over the PR range (C-82)',
  env: {
    EVENT_NAME: '${{ github.event_name }}',
    PR_BASE: '${{ github.event.pull_request.base.sha }}',
    DISPATCH_BASE: '${{ inputs.base }}',
  },
  run: [
    'set -euo pipefail',
    'BASE="origin/main"',
    'if [ "$EVENT_NAME" = "pull_request" ]; then',
    '  BASE="$PR_BASE"',
    'elif [ -n "$DISPATCH_BASE" ]; then',
    '  echo "$DISPATCH_BASE" | grep -Eq \'^[0-9a-f]{40}$\'',
    '  BASE="$DISPATCH_BASE"',
    'fi',
    'V=8.30.1',
    'curl -fsSL -o gitleaks.tgz "https://github.com/gitleaks/gitleaks/releases/download/v${V}/gitleaks_${V}_linux_x64.tar.gz"',
    'echo "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb  gitleaks.tgz" | sha256sum -c -',
    'mkdir -p "$RUNNER_TEMP/gl"',
    'tar -xzf gitleaks.tgz -C "$RUNNER_TEMP/gl" gitleaks',
    '"$RUNNER_TEMP/gl/gitleaks" git --redact --no-banner --log-opts "${BASE}..HEAD" .',
    '',
  ].join('\n'),
};

const holders = (w: Workflow) => Object.entries(w.jobs).filter(([, j]) => steps(j).some((s) => /gitleaks/i.test(s.name ?? '') || /gitleaks/i.test(s.run ?? '')));
/** The faults the pin finds in a ci.yml text; empty when the step is exactly as pinned and sits only in the guard job. */
function faults(text: string): string[] {
  const w = parse(text) as Workflow;
  const hs = holders(w);
  const out: string[] = [];
  if (hs.length !== 1 || hs[0]![0] !== 'guard') out.push(`the gitleaks step is in ${JSON.stringify(hs.map(([k]) => k))}, not only in the guard job`);
  const found = hs.flatMap(([, j]) => steps(j)).filter((s) => /gitleaks/i.test(s.name ?? '') || /gitleaks/i.test(s.run ?? ''));
  if (found.length !== 1) return [...out, `${found.length} steps mention gitleaks, expected one`];
  try { expect(found[0]).toStrictEqual(EXPECTED_STEP); } catch { out.push('the gitleaks step is not exactly the pinned object'); }
  return out;
}

describe('gitleaks step pin (seceng 6)', () => {
  const text = wfText('ci.yml');
  it('the guard job holds exactly the pinned gitleaks step, whole  [green from the start: a pin on existing behaviour]', () => {
    expect(faults(text)).toEqual([]);
  });
  it('.gitleaksignore is the reviewed file (sha256)  [green from the start; any new entry is red and needs seceng\'s review]', () => {
    expect(createHash('sha256').update(readFileSync(join(ROOT, '.gitleaksignore'))).digest('hex')).toBe(GITLEAKSIGNORE_SHA256);
  });

  const NOT_EXACT = ['the gitleaks step is not exactly the pinned object'];
  const mutate = (fn: (step: Step) => void): string => {
    const w = parse(text) as Workflow;
    fn(steps(w.jobs.guard!).find((s) => /gitleaks over the PR range/.test(s.name ?? ''))!);
    return JSON.stringify(w); // YAML is a superset of JSON, so the copy parses
  };
  it('each of these mutations on a copy is found  [mutations: `|| true`, --exit-code 0, continue-on-error, an if:, --config, GITLEAKS_CONFIG, BASE="HEAD", a changed sha256, a dropped sha256 check, a narrowed range]', () => {
    const mutations: [string, (s: Step) => void][] = [
      ['|| true after the gitleaks line', (s) => { s.run = s.run!.replace(/\.\n$/, '. || true\n'); }],
      ['--exit-code 0', (s) => { s.run = s.run!.replace('--no-banner', '--no-banner --exit-code 0'); }],
      ['continue-on-error', (s) => { s['continue-on-error' as keyof Step] = true as never; }],
      ['a step-level if', (s) => { s.if = "github.event_name != 'x'"; }],
      ['--config', (s) => { s.run = s.run!.replace('--no-banner', '--no-banner --config /dev/null'); }],
      ['GITLEAKS_CONFIG in env', (s) => { s.env = { ...s.env!, GITLEAKS_CONFIG: '/dev/null' }; }],
      ['BASE="HEAD" in the pull_request branch', (s) => { s.run = s.run!.replace('BASE="$PR_BASE"', 'BASE="HEAD"'); }],
      ['a changed sha256', (s) => { s.run = s.run!.replace('551f6fc8', 'a51f6fc8'); }],
      ['the sha256 check dropped', (s) => { s.run = s.run!.split('\n').filter((l) => !l.includes('sha256sum -c -')).join('\n'); }],
      ['the range narrowed', (s) => { s.run = s.run!.replace('"${BASE}..HEAD"', '"HEAD~1..HEAD"'); }],
    ];
    for (const [what, fn] of mutations) expect(faults(mutate(fn)), what).toEqual(NOT_EXACT);
  });
  it('the step moved out of the guard job, or a copy added elsewhere, is found  [mutations on a copy]', () => {
    const w = parse(text) as Workflow;
    const step = steps(w.jobs.guard!).find((s) => /gitleaks over the PR range/.test(s.name ?? ''))!;
    w.jobs.guard!.steps = steps(w.jobs.guard!).filter((s) => s !== step);
    (w.jobs.lint!.steps ??= []).push(step);
    expect(faults(JSON.stringify(w)).join(' ')).toMatch(/not only in the guard job/);
    const w2 = parse(text) as Workflow;
    (w2.jobs.lint!.steps ??= []).push({ ...step, name: 'gitleaks again' });
    expect(faults(JSON.stringify(w2)).join(' ')).toMatch(/not only in the guard job|2 steps/);
  });
  it('a changed .gitleaksignore is found  [mutation: one entry appended to a copy of its bytes]', () => {
    const bytes = Buffer.concat([readFileSync(join(ROOT, '.gitleaksignore')), Buffer.from('0000000000000000000000000000000000000000:x:generic-api-key:1\n')]);
    expect(createHash('sha256').update(bytes).digest('hex')).not.toBe(GITLEAKSIGNORE_SHA256);
  });
});

// seceng round 2 (4175e70d): gitleaks reads a `.gitleaks.toml` at the repository root by itself, and GITLEAKS_* variables from the environment; neither may arrive
// from outside the pinned step, and the guard job may not swallow a failure. Mutations are asserted on copies, as above.
const rootConfigs = (names: string[]) => names.filter((n) => /^\.?gitleaks\.(toml|yaml|yml|json)$/i.test(n));
type Loose = Workflow & { env?: Record<string, string> };
const outsideFaults = (text: string): string[] => {
  const w = parse(text) as Loose;
  const out: string[] = [];
  const guard = w.jobs.guard as (Workflow['jobs'][string] & { 'continue-on-error'?: unknown }) | undefined;
  if (!guard) return ['no guard job'];
  if (guard['continue-on-error'] !== undefined) out.push('the guard job has continue-on-error');
  if (steps(guard).some((s) => (s as Record<string, unknown>)['continue-on-error'] !== undefined)) out.push('a guard step has continue-on-error');
  const rest = JSON.parse(JSON.stringify(w)) as Loose;
  rest.jobs.guard!.steps = steps(rest.jobs.guard!).filter((s) => !/gitleaks over the PR range/.test(s.name ?? ''));
  if (/GITLEAKS/.test(JSON.stringify(rest))) out.push('GITLEAKS appears in ci.yml outside the pinned step');
  return out;
};

describe('gitleaks: nothing reaches it from outside the step (seceng round 2)', () => {
  const text = wfText('ci.yml');
  it('no .gitleaks.toml (or other gitleaks config) at the repository root  [green from the start]', () => {
    expect(rootConfigs(readdirSync(ROOT))).toEqual([]);
  });
  it('a config file at the root is found  [mutation: a listing with .gitleaks.toml, gitleaks.toml, .gitleaks.yaml]', () => {
    for (const n of ['.gitleaks.toml', 'gitleaks.toml', '.gitleaks.yaml']) expect(rootConfigs(['package.json', n]), n).toEqual([n]);
  });
  it('GITLEAKS appears nowhere in ci.yml outside the pinned step, and the guard job has no continue-on-error  [green from the start]', () => {
    expect(outsideFaults(text)).toEqual([]);
  });
  it('each of these on a copy is found  [mutations: GITLEAKS_CONFIG in the job env, in the workflow env, in another step\'s env, written to $GITHUB_ENV by a run body; continue-on-error on the job and on a step]', () => {
    const mutate = (fn: (w: Loose) => void) => { const w = parse(text) as Loose; fn(w); return JSON.stringify(w); };
    const G = 'GITLEAKS appears in ci.yml outside the pinned step';
    expect(outsideFaults(mutate((w) => { (w.jobs.guard as Record<string, unknown>).env = { GITLEAKS_CONFIG: '/dev/null' }; }))).toEqual([G]);
    expect(outsideFaults(mutate((w) => { w.env = { GITLEAKS_CONFIG: '/dev/null' }; }))).toEqual([G]);
    expect(outsideFaults(mutate((w) => { steps(w.jobs.guard!)[0]!.env = { GITLEAKS_CONFIG: '/dev/null' }; }))).toEqual([G]);
    expect(outsideFaults(mutate((w) => { steps(w.jobs.guard!)[0]!.run = 'echo "GITLEAKS_CONFIG=/dev/null" >> "$GITHUB_ENV"'; }))).toEqual([G]);
    expect(outsideFaults(mutate((w) => { (w.jobs.guard as Record<string, unknown>)['continue-on-error'] = true; }))).toEqual(['the guard job has continue-on-error']);
    expect(outsideFaults(mutate((w) => { (steps(w.jobs.guard!)[0] as Record<string, unknown>)['continue-on-error'] = true; }))).toEqual(['a guard step has continue-on-error']);
  });
});
