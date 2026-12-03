// POLY-143 seceng condition 6: the guard job's gitleaks step, its pin and .gitleaksignore are unchanged by this loop. A PIN ON EXISTING BEHAVIOUR:
// green on the tree from the start. The WHOLE step is compared as one exact object (name, env, run text, and no other key: no `if`, no
// `continue-on-error`, no `timeout`, no `shell`), so a tail like `|| true`, an added `--config`, `BASE="HEAD"` or a step-level `if:` all fail it.
// .gitleaksignore is pinned by sha256. Each mutation is asserted below on a COPY of ci.yml's text, never on ci.yml.
// A change to the step, the gitleaks version (the sha256 inside the run text) or .gitleaksignore needs seceng's review: update the expectation here only
// in the same change that seceng has reviewed.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ROOT, steps, wfText, type Step, type Workflow } from './helpers.ts';

const GITLEAKSIGNORE_SHA256 = 'bd01e1ba10a26a83089a00a54bdae0cef3a5b6f14c996ba5d70c374e68807722';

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
