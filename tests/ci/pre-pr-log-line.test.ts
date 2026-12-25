// POLY-184 A9: pre-pr's `full log:` line sits inside the section of the failed step it names -- after that step's own `step FAILED` header, before the next
// step's header, exactly one per section, and the file it names is that step's own log. tests/ci/pre-pr.test.ts pins the log file's content; this pins the place.
// The parser is shown to see each fault on a synthetic output (controls), then used on a real two-failure run.
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/pre-pr-log-line.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ROOT } from './helpers.ts';

type Section = { header: string; step: string; logLines: string[]; lineIndexOfLog: number };
/** Sections of a pre-pr output: from each `pre-pr: step FAILED: <job>: <name>` header to the next header or the summary line. */
function sections(out: string): Section[] {
  const lines = out.split('\n');
  const heads = lines.flatMap((l, i) => (l.startsWith('pre-pr: step FAILED: ') ? [i] : []));
  return heads.map((h, n) => {
    const end = heads[n + 1] ?? lines.findIndex((l, i) => i > h && /^pre-pr: \d+ step\(s\) failed/.test(l));
    const body = lines.slice(h + 1, end < 0 ? lines.length : end);
    return { header: lines[h]!, step: lines[h]!.slice('pre-pr: step FAILED: '.length), logLines: body.filter((l) => l.startsWith('pre-pr: full log: ')), lineIndexOfLog: body.findIndex((l) => l.startsWith('pre-pr: full log: ')) };
  });
}
/** Faults: a section without exactly one full-log line, or with that line not directly after its header. */
function placeFaults(out: string, expectSteps: number): string[] {
  const s = sections(out);
  const f: string[] = [];
  if (s.length !== expectSteps) f.push(`expected ${expectSteps} sections, found ${s.length}`);
  for (const x of s) {
    if (x.logLines.length !== 1) f.push(`${x.step}: ${x.logLines.length} full-log lines in its section`);
    else if (x.lineIndexOfLog !== 0) f.push(`${x.step}: the full-log line is not the first line after its header`);
  }
  return f;
}

describe('the parser sees each placement fault (controls)', () => {
  const ok = 'pre-pr: step FAILED: lint: A\npre-pr: full log: /x/lint-01.log\ntail a\n\npre-pr: step FAILED: lint: B\npre-pr: full log: /x/lint-02.log\ntail b\n\npre-pr: 2 step(s) failed: lint: A; lint: B\n';
  it('a well-formed output has no fault', () => expect(placeFaults(ok, 2)).toEqual([]));
  it('both log lines gathered after the second header: the first section has none  [red if: the line may drift to another step\'s section]', () =>
    expect(placeFaults('pre-pr: step FAILED: lint: A\ntail a\n\npre-pr: step FAILED: lint: B\npre-pr: full log: /x/1\npre-pr: full log: /x/2\ntail b\n', 2).length).toBeGreaterThan(0));
  it('the line after the tail (not right after the header) is a fault', () =>
    expect(placeFaults('pre-pr: step FAILED: lint: A\ntail a\npre-pr: full log: /x/1\n', 1)).toHaveLength(1));
  it('a missing section is a fault', () => expect(placeFaults(ok, 3)).toHaveLength(1));
});

describe('a real run with two failed steps', () => {
  const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd, encoding: 'utf8' });
  const caches: string[] = [];
  afterEach(() => { for (const c of caches.splice(0)) rmSync(c, { recursive: true, force: true }); });
  const noisy = (id: string) => `node -e "console.log('FIRST-${id}'); for (let i = 0; i < 80; i++) console.log('line ' + i); console.log('LAST-${id}'); process.exit(1)"`;
  function run() {
    const d = mkdtempSync(join(tmpdir(), 'poly184-a9-'));
    git(d, 'init', '-q'); git(d, 'config', 'user.email', 'a@b.c'); git(d, 'config', 'user.name', 'qa');
    mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
    writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify({
      on: ['push'],
      jobs: { lint: { steps: [{ name: 'Noisy A', run: noisy('A') }, { name: 'Noisy B', run: noisy('B') }] }, cairn: { steps: [{ name: 'Nothing', run: 'true' }] }, guard: { steps: [{ name: 'Nothing', run: 'true' }] } },
    }));
    git(d, 'add', '-A'); git(d, 'commit', '-qm', 'x');
    const cache = mkdtempSync(join(tmpdir(), 'poly184-a9-cache-'));
    caches.push(cache);
    const r = spawnSync('node', [join(ROOT, 'infra', 'ci', 'pre-pr.mjs'), '--repo', d, '--workflow', join(d, '.github', 'workflows', 'ci.yml'), '--keys', 'node', '--cairn-run', 'false', '--no-install'],
      { cwd: d, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', XDG_CACHE_HOME: cache } });
    return { out: r.stdout ?? '', cache };
  }
  it('each failed step has exactly one full-log line, first in its own section, naming that step\'s own log  [red if: the line moves, is shared, or names another step\'s file]', () => {
    const { out } = run();
    expect(placeFaults(out, 2), out.slice(-800)).toEqual([]);
    for (const s of sections(out)) {
      const path = /pre-pr: full log: (\S+)/.exec(s.logLines[0] ?? '')?.[1];
      expect(path && existsSync(path), `${s.step}: ${path}`).toBe(true);
      const mark = s.step.endsWith('A') ? 'A' : 'B';
      const other = mark === 'A' ? 'B' : 'A';
      const body = readFileSync(path!, 'utf8');
      expect(body).toContain(`FIRST-${mark}`);
      expect(body).not.toContain(`FIRST-${other}`);
    }
  });
});
