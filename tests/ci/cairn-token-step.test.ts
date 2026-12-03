// POLY-143, seceng's build review of 143d (7d4c85e3): the cairn job's `Detect path changes` step holds GH_TOKEN, so what it runs is pinned.
// Three pins on EXISTING behaviour: green on the tree from the start. Each is shown red by a mutation on a copy of the text (asserted below),
// never on ci.yml or the script themselves.
//   1. the step's run body is exactly `bash infra/ci/cairn-changes.sh` and holds no `${{` expression;
//   2. infra/ci/cairn-changes.sh uses none of GH_TOKEN, curl, wget, gh, nc;
//   3. in that script the base validation (the 40-hex check and `merge-base --is-ancestor`) comes before the first `git diff`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ROOT, steps, wfText, type Workflow } from './helpers.ts';

const SCRIPT_TEXT = readFileSync(join(ROOT, 'infra', 'ci', 'cairn-changes.sh'), 'utf8');

/** The run body of the token step in a ci.yml text: the cairn job's step that sets GH_TOKEN. */
function tokenStepRun(text: string): { run: string | undefined; holders: number } {
  const w = parse(text) as Workflow;
  const hs = steps(w.jobs.cairn ?? {}).filter((s) => s.env && 'GH_TOKEN' in s.env);
  return { run: hs[0]?.run, holders: hs.length };
}
const stepFaults = (text: string): string[] => {
  const { run, holders } = tokenStepRun(text);
  if (holders !== 1) return [`${holders} steps of the cairn job set GH_TOKEN, expected exactly one`];
  const out: string[] = [];
  if (run?.trim() !== 'bash infra/ci/cairn-changes.sh') out.push('the token step runs something other than `bash infra/ci/cairn-changes.sh`');
  if (/\$\{\{/.test(run ?? '')) out.push('the token step run body holds a ${{ }} expression');
  return out;
};
const scriptFaults = (text: string): string[] => {
  const out: string[] = [];
  for (const word of ['GH_TOKEN', 'curl', 'wget', 'gh', 'nc']) if (new RegExp(`(^|[^A-Za-z0-9_-])${word}($|[^A-Za-z0-9_-])`).test(text)) out.push(`the script uses ${word}`);
  // seceng round 2: the script's only interpreter call is `node infra/ci/anchor.mjs`; `node -e`, `python3 -c`, `bash -c`, `sh -c`, `eval` and the rest are not allowed.
  const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  const calls = [...code.matchAll(/(?<![\w./-])(node|nodejs|python3?|bash|sh|dash|zsh|perl|ruby|deno|bun|php|eval|source)(?![\w./-])[^\n]*/g)].map((m) => m[0]);
  const allowed = calls.filter((c) => /^node infra\/ci\/anchor\.mjs(?![\w-])/.test(c));
  if (allowed.length !== 1) out.push(`the script has ${allowed.length} calls of \`node infra/ci/anchor.mjs\`, expected one`);
  for (const c of calls.filter((x) => !allowed.includes(x))) out.push(`the script has an interpreter call other than \`node infra/ci/anchor.mjs\`: ${c.slice(0, 40)}`);
  const diff = text.search(/\bgit\s+diff\b/);
  const hex = text.search(/\[0-9a-f\]\{40\}/);
  const anc = text.search(/merge-base\s+--is-ancestor/);
  if (diff < 0) out.push('the script has no git diff');
  if (hex < 0 || hex > diff) out.push('the 40-hex check does not precede the first git diff');
  if (anc < 0 || anc > diff) out.push('the merge-base --is-ancestor check does not precede the first git diff');
  return out;
};

describe('the cairn job\'s token step (seceng, 143d review)', () => {
  const ci = wfText('ci.yml');
  it('the token step runs exactly `bash infra/ci/cairn-changes.sh` with no ${{ in its body  [green from the start: a pin on existing behaviour]', () => {
    expect(stepFaults(ci)).toEqual([]);
  });
  it('a second command, or an expression, in the run body is found  [mutations on a copy: `; curl x`, and `${{ github.token }}` in the body]', () => {
    expect(stepFaults(ci.replace('run: bash infra/ci/cairn-changes.sh', 'run: bash infra/ci/cairn-changes.sh; curl -s example.com'))).toEqual(['the token step runs something other than `bash infra/ci/cairn-changes.sh`']);
    const w = parse(ci) as Workflow;
    const s = steps(w.jobs.cairn!).find((x) => x.env && 'GH_TOKEN' in x.env)!;
    s.run = 'bash infra/ci/cairn-changes.sh ${{ github.token }}';
    expect(stepFaults(JSON.stringify(w))).toContain('the token step run body holds a ${{ }} expression');
  });
  it('a second step that sets GH_TOKEN in the cairn job is found  [mutation: the step duplicated in a copy]', () => {
    const w = parse(ci) as Workflow;
    const s = steps(w.jobs.cairn!).find((x) => x.env && 'GH_TOKEN' in x.env)!;
    w.jobs.cairn!.steps!.push({ ...s, name: 'Another token step' });
    expect(stepFaults(JSON.stringify(w))[0]).toMatch(/2 steps/);
  });
  it('the script uses none of GH_TOKEN, curl, wget, gh, nc, and checks the base before its first git diff  [green from the start]', () => {
    expect(scriptFaults(SCRIPT_TEXT)).toEqual([]);
  });
  it('each banned word is found in a copy of the script  [mutations: a line using each of the five]', () => {
    for (const [word, line] of [['GH_TOKEN', 'echo "$GH_TOKEN" > /dev/null'], ['curl', 'curl -s https://example.com'], ['wget', 'wget -q example.com'], ['gh', 'gh api user'], ['nc', 'nc example.com 80']] as const) {
      expect(scriptFaults(SCRIPT_TEXT.replace('set -euo pipefail', `set -euo pipefail\n${line}`)), word).toContain(`the script uses ${word}`);
    }
    expect(scriptFaults(SCRIPT_TEXT.replace('set -euo pipefail', 'set -euo pipefail\nanchor=1; echo "$ANCHOR" | grep -c gh_x'))).toEqual([]); // `gh_x` and `ancestor`, `ANCHOR`, `once` are not the banned words
  });
  it('any other interpreter call is found  [mutations: `node -e`, `python3 -c`, `bash -c`, `sh -c`, `eval`, a second node call, and `node` on another script]', () => {
    for (const line of ['node -e "process.exit(0)"', 'python3 -c "print(1)"', 'bash -c "id"', 'sh -c "id"', 'eval "$BASE"', 'node infra/ci/other.mjs', 'x="$(node -e 1)"']) {
      const f = scriptFaults(SCRIPT_TEXT.replace('set -euo pipefail', `set -euo pipefail\n${line}`));
      expect(f.length, line).toBeGreaterThan(0);
      expect(f.join(' '), line).toMatch(/interpreter call other than|expected one/);
    }
    expect(scriptFaults(SCRIPT_TEXT.replace('set -euo pipefail', 'set -euo pipefail\nnode infra/ci/anchor.mjs')).join(' ')).toMatch(/2 calls/);
    expect(scriptFaults(SCRIPT_TEXT.replace('node infra/ci/anchor.mjs', 'true')).join(' ')).toMatch(/0 calls/);
  });
  it('a git diff placed before either check is found  [mutations: a diff moved ahead of the 40-hex check, and ahead of the ancestor check]', () => {
    const early = SCRIPT_TEXT.replace('BASE="${BASE:-}"', 'BASE="${BASE:-}"\ngit diff --name-only HEAD HEAD >/dev/null');
    expect(scriptFaults(early)).toEqual(['the 40-hex check does not precede the first git diff', 'the merge-base --is-ancestor check does not precede the first git diff']);
    const mid = SCRIPT_TEXT.replace('if ! git merge-base --is-ancestor', 'git diff --name-only HEAD HEAD >/dev/null\nif ! git merge-base --is-ancestor');
    expect(scriptFaults(mid)).toEqual(['the merge-base --is-ancestor check does not precede the first git diff']);
  });
});
