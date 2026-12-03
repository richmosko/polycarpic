// POLY-143 seceng condition 6: the guard job's gitleaks step is unchanged by this loop. A PIN ON EXISTING BEHAVIOUR: green on the tree from the start
// (the step is as the ruling expects it). It is shown red by altering each pinned part in a COPY of ci.yml's text (never in ci.yml itself):
// the sha256 line, the `--log-opts "${BASE}..HEAD"` range, and the step's job. A bump of the gitleaks version updates EXPECTED_SHA256 here, in review.
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { steps, wfText, type Workflow } from './helpers.ts';

const EXPECTED_SHA256 = '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb';
const RANGE = '--log-opts "${BASE}..HEAD"';

/** The faults the pin finds in a ci.yml text; empty when the step is as pinned. */
function faults(text: string): string[] {
  const w = parse(text) as Workflow;
  const out: string[] = [];
  const holders = Object.entries(w.jobs).filter(([, j]) => steps(j).some((s) => /gitleaks/i.test(s.name ?? '') || /gitleaks/i.test(s.run ?? '')));
  if (holders.length !== 1 || holders[0]![0] !== 'guard') { out.push(`the gitleaks step is in ${JSON.stringify(holders.map(([k]) => k))}, not only in the guard job`); }
  const step = holders.flatMap(([, j]) => steps(j)).find((s) => /gitleaks over the PR range/.test(s.name ?? ''));
  if (!step) return [...out, 'no step named "gitleaks over the PR range"'];
  const run = step.run ?? '';
  if (!run.includes(`${EXPECTED_SHA256}  gitleaks.tgz" | sha256sum -c -`)) out.push('the sha256 pin line is changed or missing');
  if (!run.includes(RANGE)) out.push('the --log-opts range "${BASE}..HEAD" is changed or missing');
  return out;
}

describe('gitleaks step pin (seceng 6)', () => {
  const text = wfText('ci.yml');
  it('the guard job runs gitleaks with its sha256 pin and the PR range  [green from the start: a pin on existing behaviour]', () => {
    expect(faults(text)).toEqual([]);
  });
  it('a changed sha256 is found  [mutation: one hex digit altered in a copy]', () => {
    const bad = text.replace(EXPECTED_SHA256, EXPECTED_SHA256.replace(/^./, 'a'));
    expect(bad).not.toBe(text);
    expect(faults(bad)).toEqual(['the sha256 pin line is changed or missing']);
  });
  it('a dropped sha256 check is found  [mutation: the `sha256sum -c -` line removed in a copy]', () => {
    const bad = text.split('\n').filter((l) => !l.includes('sha256sum -c -')).join('\n');
    expect(faults(bad)).toContain('the sha256 pin line is changed or missing');
  });
  it('a changed range is found  [mutation: the range narrowed to HEAD~1..HEAD in a copy]', () => {
    const bad = text.replace(RANGE, '--log-opts "HEAD~1..HEAD"');
    expect(bad).not.toBe(text);
    expect(faults(bad)).toEqual(['the --log-opts range "${BASE}..HEAD" is changed or missing']);
  });
  it('the step moved out of the guard job is found  [mutation: the step renamed so that no guard step names it, and a copy placed in another job]', () => {
    const w = parse(text) as Workflow;
    const step = steps(w.jobs.guard!).find((s) => /gitleaks over the PR range/.test(s.name ?? ''))!;
    w.jobs.guard!.steps = steps(w.jobs.guard!).filter((s) => s !== step);
    (w.jobs.lint!.steps ??= []).push(step);
    const moved = JSON.stringify(w); // YAML is a superset of JSON, so the copy parses
    expect(faults(moved).join(' ')).toMatch(/not only in the guard job/);
  });
});
