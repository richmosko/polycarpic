// POLY-184 A4 (the writer) and A1 (the image step) -- process/cairn/reviews/POLY-184/record-format.md with seceng's S1-S6, S11-S14 and F6, F7.
// Contract the build implements:
//   * pre-pr, default invocation (no --workflow, no --repo), writes `<git rev-parse --absolute-git-dir>/pre-pr-record.json` (mode 0600) at the end of a run that
//     started on a clean tree, with the cairn Python suite step run and exited 0, and every earlier step of the cairn job ran-ok or skipped by design (F6).
//     Fields: schema 1; commit and tree (40-hex); toplevel; written; steps [{job,name,command,status}] with status ran-ok|failed|skipped|not-run; image
//     ('ran-ok' or {not-run reason: no-image-key|--no-image|docker-unavailable}); overall green|red; not_run (contains 'Trivy scans').
//     The suite entry's command is exactly `python3 scripts/cairn/run_tests.py --gate finish`.
//   * no record: dirty tree, --cairn-run false|ledger, suite failed or not run, an earlier cairn step failed, --workflow or --repo given. A stale record is deleted
//     when pre-pr starts. A failed step in another job does NOT stop the record; the run still exits 1.
//   * `--no-image` skips the image steps. The image steps come from ci.yml's `image` job ("Build the image (local, no push)", the route count, the built-image check),
//     run in the clean checkout, with no push/login/secret/ssh/host network/mount/privileged, only the GIT_COMMIT build arg, and EXPECTED_ROUTES from
//     auth-route-count.mjs (an inherited value is dropped). Not run: the last line says `pre-pr: green (image NOT built or checked: <reason>)`, never a bare green
//     while the image key is on, and the skipped steps are named.
// The fixture repo holds ci.yml with every `run:` replaced by `true` except the steps a case needs; a stub docker records its calls. No container, no network.
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/pre-pr-record.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { ROOT, wfPath, type Workflow } from './helpers.ts';

const SCRIPT = join(ROOT, 'infra', 'ci', 'pre-pr.mjs');
const SUITE = 'Run cairn Python suite';
const SUITE_CMD = 'python3 scripts/cairn/run_tests.py --gate finish';
const KEEP = new Set([SUITE, 'gitleaks over the PR range (C-82)', 'Build the image (local, no push)', 'Sign-in route count from the source list (the image check\'s expected value; POLY-186)', 'Built-image check (no package manager, non-root)']);

type Opts = { suite?: number; fail?: { job: string; name: string }; dirty?: boolean; docker?: 'stub' | 'down' | 'none'; routes?: string; imageIf?: string };
type Fx = { dir: string; gitdir: string; docker: string; calls: string };
const git = (cwd: string, ...a: string[]) => spawnSync('git', a, { cwd, encoding: 'utf8' });

function fixture(o: Opts = {}): Fx {
  const d = mkdtempSync(join(tmpdir(), 'poly184-rec-'));
  git(d, 'init', '-q'); git(d, 'config', 'user.email', 'a@b.c'); git(d, 'config', 'user.name', 'qa');
  const w = parse(readFileSync(wfPath('ci.yml'), 'utf8')) as Workflow;
  for (const [id, j] of Object.entries(w.jobs))
    for (const s of j.steps ?? []) {
      if (typeof s.run === 'string' && !KEEP.has(s.name ?? '') && !(id === 'cairn' && /Parse the real tracker/.test(s.name ?? ''))) s.run = 'true';
      if (o.fail && o.fail.job === id && s.name === o.fail.name) s.run = 'exit 1';
      if (id === 'cairn' && /Parse the real tracker/.test(s.name ?? '') && !(o.fail?.job === 'cairn' && o.fail.name === s.name)) s.run = 'true';
    }
  if (o.imageIf) w.jobs.image!.if = o.imageIf;
  mkdirSync(join(d, '.github', 'workflows'), { recursive: true });
  writeFileSync(join(d, '.github', 'workflows', 'ci.yml'), stringify(w));
  mkdirSync(join(d, 'scripts', 'cairn'), { recursive: true });
  writeFileSync(join(d, 'scripts', 'cairn', 'run_tests.py'), `import sys\nsys.exit(${o.suite ?? 0})\n`);
  cpSync(join(ROOT, 'infra', 'ci'), join(d, 'infra', 'ci'), { recursive: true });
  writeFileSync(join(d, 'infra', 'ci', 'auth-route-count.mjs'), `console.log(${o.routes ?? '7'});\n`);
  writeFileSync(join(d, 'infra', 'ci', 'pre-pr.mjs'), '// not the script under test\n');
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'x');
  // a merge base, so the secret scan has a range and, with a gitleaks stub at the pinned version, passes
  git(d, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(d, 'tracked.txt'), 'x');
  git(d, 'add', 'tracked.txt'); git(d, 'commit', '-qm', 'second');
  if (o.dirty) writeFileSync(join(d, 'untracked.txt'), 'x');
  const bin = mkdtempSync(join(tmpdir(), 'poly184-bin-'));
  const calls = join(bin, 'calls');
  writeFileSync(calls, '');
  const pin = /^\s*V=(\d+\.\d+\.\d+)$/m.exec((w.jobs.guard!.steps ?? []).map((x) => x.run ?? '').join('\n'))?.[1] ?? '0.0.0';
  writeFileSync(join(bin, 'gitleaks'), `#!/bin/sh\n[ "$1" = version ] && echo ${pin}\nexit 0\n`);
  chmodSync(join(bin, 'gitleaks'), 0o755);
  const mode = o.docker ?? 'stub';
  if (mode !== 'none')
    writeFileSync(join(bin, 'docker'), mode === 'down' ? '#!/bin/sh\nexit 1\n' :
      `#!/bin/sh\necho "cwd=$(pwd) args=$*" >> "${calls}"\ncase "$1" in info) exit 0;; image) echo node; exit 0;; *) exit 0;; esac\n`);
  if (mode !== 'none') chmodSync(join(bin, 'docker'), 0o755);
  return { dir: d, gitdir: git(d, 'rev-parse', '--absolute-git-dir').stdout.trim(), docker: bin, calls };
}
function run(fx: Fx, args: string[] = [], env: Record<string, string> = {}, cwd = fx.dir) {
  const base = ['--keys', 'layers', '--cairn-run', 'true', '--no-install'];
  const r = spawnSync('node', [SCRIPT, ...base, ...args], { cwd, encoding: 'utf8', env: { PATH: `${fx.docker}:${process.env.PATH ?? ''}`, HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), 'poly184-xdg-')), ...env } });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
}
const recordPath = (fx: Fx) => join(fx.gitdir, 'pre-pr-record.json');
const record = (fx: Fx) => JSON.parse(readFileSync(recordPath(fx), 'utf8')) as Record<string, any>;
const noImage = ['--no-image'];

describe('A4 writer: when a record is written (S11, F6, F7)', () => {
  it('a clean tree, the suite ran and passed: the record binds the 40-hex commit and tree, the toplevel, the exact command, mode 0600  [red if: no record, a short sha, or another command string]', () => {
    const fx = fixture();
    const r = run(fx, noImage);
    expect(existsSync(recordPath(fx)), r.out + r.err).toBe(true);
    const rec = record(fx);
    expect(rec.schema).toBe(1);
    expect(rec.commit).toBe(git(fx.dir, 'rev-parse', 'HEAD').stdout.trim());
    expect(rec.tree).toBe(git(fx.dir, 'rev-parse', 'HEAD^{tree}').stdout.trim());
    expect(rec.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(rec.tree).toMatch(/^[0-9a-f]{40}$/);
    expect(rec.toplevel).toBe(git(fx.dir, 'rev-parse', '--show-toplevel').stdout.trim());
    const suite = (rec.steps as { job: string; name: string; command: string; status: string }[]).find((s) => s.name === SUITE);
    expect(suite).toMatchObject({ job: 'cairn', command: SUITE_CMD, status: 'ran-ok' });
    expect(rec.not_run).toContain('Trivy scans');
    expect(statSync(recordPath(fx)).mode & 0o777).toBe(0o600);
  });
  it('another job\'s step failed, the suite passed: a record IS written (overall red) and the run exits 1  [red if: the record is keyed on a fully green run]', () => {
    const fx = fixture({ fail: { job: 'lint', name: 'Record timing' } });
    // a step in SKIP cannot be failed; fail the first lint step that is a plain run step instead
    const w = parse(readFileSync(join(fx.dir, '.github', 'workflows', 'ci.yml'), 'utf8')) as Workflow;
    const victim = w.jobs.lint!.steps!.find((s) => s.name === 'Layer map checks (criterion 6)')!; // runs under the layers key, not in SKIP
    victim.run = 'exit 1';
    writeFileSync(join(fx.dir, '.github', 'workflows', 'ci.yml'), stringify(w));
    git(fx.dir, 'commit', '-qam', 'fail one lint step');
    const r = run(fx, noImage);
    expect(r.code).toBe(1);
    expect(existsSync(recordPath(fx)), r.out).toBe(true);
    expect(record(fx).overall).toBe('red');
    expect((record(fx).steps as { name: string; status: string }[]).find((s) => s.name === victim.name)?.status).toBe('failed');
  });
  it('the suite failed: no record  [red if: a failed suite leaves a record]', () => {
    const fx = fixture({ suite: 1 });
    run(fx, noImage);
    expect(existsSync(recordPath(fx))).toBe(false);
  });
  for (const v of ['false', 'ledger'])
    it(`--cairn-run ${v}: the suite did not run, no record  [red if: a record says the suite passed when it was not run]`, () => {
      const fx = fixture();
      const r = spawnSync('node', [SCRIPT, '--keys', 'layers', '--cairn-run', v, '--no-install', '--no-image'], { cwd: fx.dir, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: process.env.TMPDIR ?? '/tmp', XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), 'x-')) } });
      expect(r.status === null).toBe(false);
      expect(existsSync(recordPath(fx))).toBe(false);
    });
  it('a dirty tree at the start: no record (the run checks only HEAD)  [red if: a dirty run is recorded]', () => {
    const fx = fixture({ dirty: true });
    run(fx, noImage);
    expect(existsSync(recordPath(fx))).toBe(false);
  });
  it('F6: a step of the cairn job before the suite failed and the suite exited 0: no record  [red if: the suite ran in a changed environment and is recorded]', () => {
    const fx = fixture({ fail: { job: 'cairn', name: 'Parse the real tracker (cairn check)' } });
    const r = run(fx, noImage);
    expect(r.code).toBe(1);
    expect(existsSync(recordPath(fx)), r.out).toBe(false);
  });
  it('F7: --workflow or --repo given, the suite green: no record  [red if: a non-default invocation is recorded]', () => {
    const a = fixture();
    run(a, ['--workflow', join(a.dir, '.github', 'workflows', 'ci.yml'), ...noImage]);
    expect(existsSync(recordPath(a)), '--workflow').toBe(false);
    const b = fixture();
    run(b, ['--repo', b.dir, ...noImage], {}, tmpdir());
    expect(existsSync(recordPath(b)), '--repo').toBe(false);
  });
  it('a stale record is deleted when pre-pr starts, so a run that ends without the suite passing leaves none  [red if: an old record survives]', () => {
    const fx = fixture({ suite: 1 });
    writeFileSync(recordPath(fx), JSON.stringify({ schema: 1, commit: 'a'.repeat(40), tree: 'b'.repeat(40) }));
    run(fx, noImage);
    expect(existsSync(recordPath(fx))).toBe(false);
  });
  it('the record is not inside the working tree, so no commit can carry it (S13)', () => {
    const fx = fixture();
    run(fx, noImage);
    expect(recordPath(fx).startsWith(realpathSync(fx.dir) + '/.git')).toBe(true);
    expect(git(fx.dir, 'status', '--porcelain').stdout).toBe('');
  });
});

describe('A1: the image line is never a bare green when the image did not run (S5)', () => {
  const lastLine = (out: string) => out.trim().split('\n').pop() ?? '';
  it('--no-image with the image key on: the record says not-run with the reason, the last line names it  [red if: a bare `pre-pr: green`]', () => {
    const fx = fixture();
    const r = run(fx, ['--keys', 'layers,image', ...noImage]);
    expect(r.out).toMatch(/image NOT built or checked: --no-image/);
    expect(lastLine(r.out)).not.toBe('pre-pr: green');
    if (existsSync(recordPath(fx))) expect(record(fx).image).toMatchObject({ status: 'not-run', reason: '--no-image' });
  });
  it('Docker not answering: the same, with the reason and the skipped steps named  [red if: the image steps drop out silently]', () => {
    const fx = fixture({ docker: 'down' });
    const r = run(fx, ['--keys', 'layers,image']);
    expect(r.out).toMatch(/image NOT built or checked: docker-unavailable/);
    expect(r.out).toContain('Build the image (local, no push)');
    expect(r.out).toContain('Built-image check');
    expect(lastLine(r.out)).not.toBe('pre-pr: green');
  });
  it('no docker on PATH at all: the same reason  [red if: a missing binary is a crash or a pass]', () => {
    const fx = fixture({ docker: 'none' });
    const r = run(fx, ['--keys', 'layers,image'], { PATH: dirsWithout('docker', fx.docker) });
    expect(r.out.length, `pre-pr produced no output at all (it could not start): ${r.err}`).toBeGreaterThan(0);
    expect(r.out).toContain('pre-pr: checking the committed HEAD');
    expect(r.out).toMatch(/image NOT built or checked: docker-unavailable/);
  });
  it('the image key off: the record says no-image-key and the last line is not changed by the image  [red if: the image runs without its key]', () => {
    const fx = fixture();
    const r = run(fx, []);
    expect(readFileSync(fx.calls, 'utf8'), 'no docker call').toBe('');
    if (existsSync(recordPath(fx))) expect(record(fx).image).toMatchObject({ status: 'not-run', reason: 'no-image-key' });
    expect(r.out).not.toMatch(/image NOT built/);
  });
});

/**
 * A PATH made of ONE temp directory holding links to exactly the tools the fixture run needs, and no docker (the fixture bin has the gitleaks stub only), so
 * "no docker" holds on a runner where docker sits in /usr/bin beside node and git as well as on a Mac where it sits apart.
 */
function dirsWithout(_bin: string, extra: string): string {
  const only = mkdtempSync(join(tmpdir(), 'poly184-tools-'));
  const path = (process.env.PATH ?? '').split(':').filter(Boolean);
  for (const t of ['node', 'git', 'bash', 'sh', 'env', 'python3', 'true', 'cat', 'rm', 'mkdir', 'uname', 'ls', 'sed', 'grep', 'tr', 'sort', 'head', 'tail', 'dirname', 'basename', 'mktemp', 'date', 'chmod', 'cp', 'mv', 'ln', 'wc', 'awk']) {
    const from = path.map((d) => join(d, t)).find((f) => existsSync(f));
    if (from) symlinkSync(from, join(only, t));
  }
  expect(existsSync(join(only, 'docker')), 'the tool directory holds no docker').toBe(false);
  return [extra, only].join(':');
}

describe('A1: the image steps run in the clean checkout with nothing extra (S1, S2, S3, S6)', () => {
  const fx = fixture();
  const r = run(fx, ['--keys', 'layers,image'], { EXPECTED_ROUTES: '999' });
  const calls = readFileSync(fx.calls, 'utf8').split('\n').filter(Boolean);
  it('docker build runs once, in the pre-pr checkout and not in the working tree, for polycarpic:ci  [red if: the context is the repository root (S1)]', () => {
    const b = calls.filter((c) => / args=build /.test(c));
    expect(b, r.out + r.err).toHaveLength(1);
    expect(b[0]).toMatch(/cwd=\S*polycarpic-pre-pr-[0-9a-f]{8}-\S*\/checkout /);
    expect(b[0]).not.toContain(`cwd=${fx.dir} `);
    expect(b[0]).toMatch(/-t polycarpic:ci /);
  });
  it('the build line carries only the GIT_COMMIT build arg and no secret, ssh, host network, mount, privileged, pull-from-elsewhere or cache-from  [red if: a local variant of the build exists (S2)]', () => {
    const b = calls.find((c) => / args=build /.test(c)) ?? '';
    expect(b).not.toMatch(/--secret|--ssh|--network|--privileged|--cap-add|(^|\s)-v\s|--volume|--mount|--cache-from|--push|--output/);
    const args = [...b.matchAll(/--build-arg\s+(\S+)/g)].map((m) => m[1]!.split('=')[0]);
    expect(args).toEqual(['GIT_COMMIT']);
  });
  it('nothing is pushed, tagged for a registry or logged in to  [red if: S6 is broken]', () => {
    for (const c of calls) {
      expect(c).not.toMatch(/ args=(push|login|logout|tag|trust|manifest)\b/);
      expect(c).not.toMatch(/ghcr\.io|docker\.io|registry/);
    }
  });
  it('the route count the check receives is the checkout\'s own (7 from the stub), never the exported 999  [red if: an inherited EXPECTED_ROUTES is used (S3)]', () => {
    const e = calls.flatMap((c) => [...c.matchAll(/EXPECTED_ROUTES=(\S+)/g)].map((m) => m[1]));
    expect(e.length, calls.join('\n')).toBeGreaterThan(0);
    for (const v of e) expect(v).toBe('7');
  });
});

describe('A1: the plan derives the image steps from ci.yml and refuses what it cannot class (S2)', () => {
  const plan = (w: Workflow) => {
    const f = join(mkdtempSync(join(tmpdir(), 'poly184-plan-')), 'ci.yml');
    writeFileSync(f, stringify(w));
    const r = spawnSync('node', [SCRIPT, '--plan', '--keys', 'image', '--jobs', 'image', '--cairn-run', 'false', '--workflow', f], { cwd: ROOT, encoding: 'utf8' });
    return { code: r.status, rows: (r.stdout ?? '').split('\n').filter(Boolean).map((l) => l.split('\t') as [string, string, string]), err: r.stderr ?? '' };
  };
  const real = () => parse(readFileSync(wfPath('ci.yml'), 'utf8')) as Workflow;
  it('the build, the route count and the built-image check are `run`; Compose, Trivy and the container tests are `skip` with a reason  [red if: the image job is not planned, or Trivy runs on the Mac]', () => {
    const p = plan(real());
    expect(p.code, p.err).toBe(0);
    const by = (n: RegExp) => p.rows.find((r) => n.test(r[2]));
    for (const n of [/Build the image/, /Sign-in route count/, /Built-image check/]) expect(by(n)?.[0], String(n)).toBe('run');
    for (const n of [/Install Trivy/, /Trivy scan of the local image/, /Install the pinned Compose/]) expect(by(n)?.[0], String(n)).toBe('skip');
  });
  it('an added image step that pushes is refused by name  [red if: an unclassified docker step runs locally]', () => {
    const w = real();
    w.jobs.image!.steps!.splice(10, 0, { name: 'Push it', run: 'docker push ghcr.io/x/y:ci' });
    const p = plan(w);
    expect(p.code).toBe(2);
    expect(p.err).toMatch(/Push it/);
  });
});

// POLY-184 F9 (seceng build review 12edd3c0): CI's image job runs on image, node or backup, so pre-pr's image steps follow the image job's OWN `if:` in ci.yml,
// not a hand-kept key. With the trigger on and the image not run, the output names it, "left to CI" lists image, and the last line is never a bare green.
describe('F9: the image trigger is the image job\'s `if:`, read from ci.yml', () => {
  const builds = (fx: Fx) => readFileSync(fx.calls, 'utf8').split('\n').filter((c) => / args=build /.test(c)).length;
  const lastLine = (out: string) => out.trim().split('\n').pop() ?? '';
  for (const key of ['node', 'backup', 'image'])
    it(`--keys ${key}: the image is built and checked (docker answers)  [red if: only the image key triggers the build]`, () => {
      const fx = fixture();
      const r = run(fx, ['--keys', `layers,${key}`]);
      expect(builds(fx), r.out + r.err).toBe(1);
    });
  for (const key of ['node', 'backup'])
    it(`--keys ${key}, docker down: the output says the image was NOT built or checked, left to CI lists image, the last line is not a bare green  [red if: a node-only diff ends on a bare green]`, () => {
      const fx = fixture({ docker: 'down' });
      const r = run(fx, ['--keys', `layers,${key}`]);
      expect(r.out).toMatch(/image NOT built or checked: docker-unavailable/);
      expect(r.out).toMatch(/left to CI:[^\n]*\bimage\b/);
      expect(lastLine(r.out)).not.toBe('pre-pr: green');
    });
  for (const key of ['node', 'backup'])
    it(`--keys ${key} with --no-image: named with its reason, never a bare green`, () => {
      const fx = fixture();
      const r = run(fx, ['--keys', `layers,${key}`, '--no-image']);
      expect(r.out).toMatch(/image NOT built or checked: --no-image/);
      expect(lastLine(r.out)).not.toBe('pre-pr: green');
      expect(builds(fx)).toBe(0);
    });
  it('--keys layers (no image trigger): no build, no NOT-built line  [control: the trigger is not "always"]', () => {
    const fx = fixture();
    const r = run(fx, ['--keys', 'layers']);
    expect(builds(fx)).toBe(0);
    expect(r.out).not.toMatch(/image NOT built/);
  });
  it('a ci.yml whose image job `if:` names only the e2e key: node no longer builds, e2e does  [red if: the trigger is a hand-kept key list]', () => {
    const a = fixture({ imageIf: "needs.changes.outputs.e2e == 'true'" });
    run(a, ['--keys', 'layers,node']);
    expect(builds(a), 'node under the mutant').toBe(0);
    const b = fixture({ imageIf: "needs.changes.outputs.e2e == 'true'" });
    run(b, ['--keys', 'layers,e2e']);
    expect(builds(b), 'e2e under the mutant').toBe(1);
  });
  it('a ci.yml whose image job `if:` is outside the grammar is refused with exit 2 naming the job  [red if: an unreadable trigger falls back to a default]', () => {
    const fx = fixture({ imageIf: "github.actor == 'x'" });
    const r = run(fx, ['--keys', 'layers,node']);
    expect(r.code).toBe(2);
    expect(r.out + r.err).toMatch(/image/);
  });
});
