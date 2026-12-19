// POLY-128 ruling R9, changed by POLY-133g: Playwright runs in its own `e2e` job, five legs, one runner each.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, steps, wf } from './helpers.ts';

const w = wf('ci.yml');
// Rule (POLY-136 ruling item 5): every `exit` is followed by a nonzero integer literal, except exactly one `exit 0` on the
// affected-only line, which comes before the browser install. Nothing but whitespace after the last `fi`; no `||` on turbo.
function exitViolations(run: string): string[] {
  const out: string[] = [];
  const lines = run.split('\n').filter((l) => !/^\s*#/.test(l));
  const install = lines.findIndex((l) => l.includes('playwright install chromium'));
  let zero = 0;
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/\b(exit|return)\b(.*)/g)) {
      const lit = /^\s+([0-9]+)\b/.exec(m[2] ?? '');
      if (m[1] === 'return' || !lit) out.push(`line ${i}: ${m[1]} without a nonzero literal`);
      else if (Number(lit[1]) === 0) {
        zero += 1;
        const ok = l.includes("grep -q '@poly/web' affected.txt") && install >= 0 && i < install && /; then (echo "E2E_STEP_SKIPPED=1" >> "\$GITHUB_ENV"; )?echo "[^"]*"; exit 0; fi\s*$/.test(l);
        if (!ok) out.push(`line ${i}: exit 0 outside the affected-only skip`);
      }
    }
    if (/turbo run e2e/.test(l) && /\|\|/.test(l)) out.push(`line ${i}: turbo run e2e carries ||`);
  });
  if (zero > 1) out.push('more than one exit 0');
  const lastFi = lines.map((l) => /^\s*fi\s*$/.test(l)).lastIndexOf(true);
  if (lastFi >= 0 && lines.slice(lastFi + 1).some((l) => l.trim() !== '')) out.push('commands after the last fi');
  return out;
}
const runs = () => steps(w.jobs.e2e!).map((s) => `${s.run ?? ''}`).join('\n');

describe('ci.yml: web e2e in the e2e job in legs (POLY-128 R9, POLY-133g)', () => {
  it('job set is the pinned one  [red if: an e2e/playwright job is added or dropped at top level]', () => {
    expect(Object.keys(w.jobs).sort()).toEqual(['app', 'backup', 'cairn', 'changes', 'db', 'deploy-real', 'e2e', 'guard', 'image', 'lint', 'provision', 'unit']);
  });
  it('e2e runs `turbo run e2e` with --affected  [red if: the e2e step is missing or runs unaffected]', () => {
    expect(runs()).toMatch(/turbo run e2e[^\n]*--affected/);
  });
  it('e2e installs Chromium for Playwright  [red if: no `playwright install ... chromium` step]', () => {
    expect(runs()).toMatch(/playwright install[^\n]*chromium/);
  });
  it('the Chromium install happens before the e2e run  [red if: order swapped]', () => {
    const r = runs();
    expect(r.search(/playwright install/)).toBeGreaterThanOrEqual(0);
    expect(r.search(/playwright install/)).toBeLessThan(r.search(/turbo run e2e/));
  });
  it('e2e keeps its 15-minute job timeout  [red if: raised to absorb e2e]', () => {
    expect(w.jobs.e2e!['timeout-minutes']).toBe(15);
  });
  // POLY-86: a live apt download must not be a precondition of the required check.
  const e2e = () => steps(w.jobs.e2e!).find((s) => s.name?.startsWith('Web e2e'))!;
  it('Chromium install is split from system deps, both bounded, deps non-fatal  [red if: `install --with-deps` returns, or the deps line loses `timeout` or `|| ...`, or install-deps runs without the launch probe, or a plain `timeout` loses `-k`]', () => {
    const r = e2e().run ?? '';
    expect(r).not.toMatch(/--with-deps/);
    expect(r).toMatch(/timeout -k \d+ \d+ [^\n]*playwright install chromium/);
    expect(r).toMatch(/timeout -k \d+ \d+ [^\n]*playwright install-deps chromium[^\n]*\\?\n?[^\n]*\|\|/);
    expect(r).toMatch(/if ! timeout -k \d+ \d+ [^\n]*node -e[^\n]*; then\n\s*timeout -k \d+ \d+ [^\n]*install-deps/);
  });
  it('a second probe after install-deps fails the step  [red if: the post-install-deps probe or its `exit 1` is removed]', () => {
    const r = e2e().run ?? '';
    expect(r).toMatch(/install-deps[\s\S]*?\n\s*timeout -k \d+ \d+ [^\n]*node -e[^\n]*\|\| \{[^\n]*exit 1; \}\n\s*fi/);
  });
  it('the real step passes the exit rule  [red if: the step gains an exit that is not the affected-only skip or a nonzero failure]', () => {
    expect(exitViolations(e2e().run ?? '')).toEqual([]);
  });
  // POLY-136 item 5: one rule, shown red on each mutation of the real step (the old two regexes missed most of them).
  const mutate = (name: string, f: (r: string) => string) =>
    it(`exit rule is red on: ${name}  [red if: exitViolations stops flagging it]`, () => {
      const r = e2e().run ?? '';
      const m = f(r);
      expect(m).not.toBe(r);
      expect(exitViolations(m).length).toBeGreaterThan(0);
    });
  mutate('a mid-line `; exit 0; fi` after the install', (r) => r.replace('playwright install chromium', 'playwright install chromium; if true; then exit 0; fi'));
  mutate('a bare `exit`', (r) => r.replace('exit 1; }', 'exit; }'));
  mutate('`exit $X`', (r) => r.replace('exit 1; }', 'exit $X; }'));
  mutate('`exit 0 # note` at the end', (r) => `${r.trimEnd()}\nexit 0 # note\n`);
  mutate('a second `exit 0` in place of the probe failure', (r) => r.replace('exit 1; }', 'exit 0; }'));
  mutate('`turbo run e2e || true`', (r) => r.replace('turbo run e2e --affected', 'turbo run e2e --affected || true'));
  mutate('a `return`', (r) => r.replace('exit 1; }', 'return 0; }'));
  mutate('an early `exit 0` on a line before the affected check', (r) => `exit 0\n${r}`);
  mutate('the affected-only skip moved after the browser install', (r) => {
    const l = r.split('\n');
    const i = l.findIndex((x) => x.includes("grep -q '@poly/web'"));
    const [skip] = l.splice(i, 1);
    l.splice(l.findIndex((x) => x.includes('playwright install chromium')) + 1, 0, skip!);
    return l.join('\n');
  });
  mutate('commands after the last `fi`', (r) => `${r.trimEnd()}\necho done\n`);
  it('the e2e step has its own timeout and still runs turbo e2e with no skip  [red if: timeout-minutes removed, or e2e made conditional on deps]', () => {
    expect(e2e()['timeout-minutes']).toBeLessThanOrEqual(10);
    expect(e2e()['timeout-minutes']).toBeGreaterThan(0);
    expect(e2e().run).toMatch(/turbo run e2e --affected/);
    expect(e2e().run).not.toMatch(/--grep|--skip|test\.skip/);
  });
  it('the Playwright browser cache step precedes the e2e step  [red if: cache step removed or moved after]', () => {
    const names = steps(w.jobs.e2e!).map((s) => s.name ?? '');
    expect(names.indexOf('Cache Playwright browsers')).toBeGreaterThanOrEqual(0);
    expect(names.indexOf('Cache Playwright browsers')).toBeLessThan(names.findIndex((n) => n.startsWith('Web e2e')));
  });
});

// POLY-133g: the suite is split so each shard leaves slack under the step cap; the shard count appears in three places and must agree.
describe('ci.yml: the e2e shards (POLY-133g)', () => {
  const job = w.jobs.e2e!;
  const strat = job.strategy as { 'fail-fast'?: boolean; matrix?: { include?: { leg: string; args: string }[] } };
  const step = () => steps(job).find((s) => s.name?.startsWith('Web e2e'))!;
  it('chromium-1..N then rate-limit, none cancelling the others  [red if: fail-fast hides a second failure, or a leg is dropped]', () => {
    // POLY-256: the chromium shard count is free (e2e-shards.test.ts pins 1..N, N >= 3); the legs are chromium-1..N then rate-limit.
    const names = strat.matrix?.include?.map((l) => l.leg) ?? [];
    expect(names).toEqual([...Array.from({ length: names.length - 1 }, (_, i) => `chromium-${i + 1}`), 'rate-limit']);
    expect(strat['fail-fast']).toBe(false);
  });
  it('the chromium shards cover 1..N of N, and rate-limit runs alone without its dependency  [red if: a shard is missing or duplicated, the shard count disagrees, or rate-limit runs with the whole chromium project (every shard of it would then run everything)]', () => {
    const legs = strat.matrix!.include!;
    const sh = legs.filter((l) => /--shard=/.test(l.args));
    const n = sh.length;
    expect(sh.map((l) => l.args)).toEqual(Array.from({ length: n }, (_, i) => `--project=chromium --shard=${i + 1}/${n}`));
    expect(legs.filter((l) => !/--shard=/.test(l.args)).map((l) => l.args)).toEqual(['--project=rate-limit --no-deps']);
  });
  it('both turbo lines pass the leg arguments from env, not from ${{ }} in run  [red if: a leg runs the whole suite]', () => {
    const r = step().run ?? '';
    expect(r.match(/turbo run e2e[^\n]*-- --reporter=list "\$\{pw\[@\]\}"/g)?.length).toBe(2);
    expect(r).toMatch(/read -r -a pw <<< "\$PW_ARGS"/);
    expect(step().env?.PW_ARGS).toBe('${{ matrix.args }}');
    expect(r).not.toContain('${{');
  });
  it('the e2e step keeps a 10-minute cap and the job outlives it  [red if: the cap is raised to absorb growth instead of adding a shard]', () => {
    expect(step()['timeout-minutes']).toBe(10);
  });
  it('each shard uploads its own timing artifact  [red if: legs share an artifact name]', () => {
    const up = steps(job).find((s) => s.uses?.startsWith('actions/upload-artifact@'))!;
    expect(String(up.with?.name)).toContain('${{ matrix.leg }}');
  });
  it('the unit job no longer runs a browser  [red if: e2e returns to unit]', () => {
    const r = steps(w.jobs.unit!).map((s) => s.run ?? '').join('\n');
    expect(r).not.toMatch(/playwright|turbo run e2e/);
  });
});

// POLY-143 ruling §2, L2: every e2e leg runs the leg guard straight after the e2e step.
describe('ci.yml: the e2e leg guard (POLY-143 L2)', () => {
  const ss = () => steps(w.jobs.e2e!);
  const e2eIdx = () => ss().findIndex((s) => /turbo run e2e/.test(s.run ?? ''));
  it('the e2e step writes E2E_STEP_START before and E2E_STEP_END after the e2e command  [red if: the guard has no clock to read]', () => {
    const run = ss()[e2eIdx()]!.run ?? '';
    expect(run).toMatch(/E2E_STEP_START=\$\(date \+%s\)"? >> "?\$GITHUB_ENV/);
    expect(run).toMatch(/E2E_STEP_END=\$\(date \+%s\)"? >> "?\$GITHUB_ENV/);
    expect(run.search(/E2E_STEP_START=/)).toBeLessThan(run.search(/turbo run e2e/));
    expect(run.search(/E2E_STEP_END=/)).toBeGreaterThan(run.search(/turbo run e2e/));
  });
  it('the step after the e2e step runs infra/ci/leg-budget.mjs, only when the e2e step passed  [red if: the step is removed, or runs on a failed leg and hides the real failure]', () => {
    const next = ss()[e2eIdx() + 1];
    expect(next?.run).toMatch(/node infra\/ci\/leg-budget\.mjs/);
    expect(next?.if).toMatch(/success\(\)/);
  });
  it('the e2e step keeps its 10-minute cap and budgets.json fails a leg at 0.8 or below  [red if: fail: 0.95 or the cap raised]', () => {
    expect(ss()[e2eIdx()]!['timeout-minutes']).toBe(10);
    const b = JSON.parse(readFileSync(join(ROOT, 'infra', 'ci', 'budgets.json'), 'utf8')) as { e2eLeg?: { cap: number; fail: number } };
    expect(b.e2eLeg?.cap).toBe(600);
    expect(b.e2eLeg!.fail).toBeLessThanOrEqual(0.8);
  });
});
