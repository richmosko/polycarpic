#!/usr/bin/env node
// POLY-143 item 1: the pre-PR check. It runs what CI's `lint`, `cairn` and `guard` jobs run, on the committed HEAD in a clean checkout,
// before the PR opens. No container, no browser, no database. Uncommitted changes are not checked, and the first line says so when there are any.
//
//   node infra/ci/pre-pr.mjs                run the check on this repository's HEAD against origin/main
//   node infra/ci/pre-pr.mjs --plan [--keys <csv>] [--cairn-run true|false|ledger] [--workflow <file>] [--jobs <csv>]
//                                           print `<run|skip|refuse>\t<job>\t<step name>` for every step, in order; exit 2 when anything is refused
//   node infra/ci/pre-pr.mjs --readers --repo <dir> --changed <csv>
//                                           print the test files that read a changed file by name (POLY-184 A3; infra/ci/readers.mjs), one per line
//   options for a run: --repo <dir> --workflow <file> --keys <csv> --cairn-run <v> --no-install --changed <csv>
//
// The steps are DERIVED from .github/workflows/ci.yml (jobs.lint, jobs.cairn, jobs.guard), never listed here. Each step is put in one class:
//   run     a `run:` step whose `if:` is true for the computed change keys;
//   skip    a step named in SKIP below (with its reason), or a `run:` step whose `if:` is false;
//   refuse  anything else: a `uses:` step not in SKIP, an `if:` the evaluator cannot read, a `${{ }}` it cannot resolve. A new CI step therefore
//           either runs here or fails this check loudly until someone classifies it. It never drops out silently.
// The `if:` grammar is the one ci.yml uses: `needs.changes.outputs.<key> == 'true'`, `steps.changes.outputs.run == '<v>'`, `always()`, joined by `||`; `needs` terms may also be `!= 'true'` and joined by `&&` (which binds first; no parentheses).
// A `${{ secrets.* }}` or `${{ github.token }}` is refused by name; nothing is ever filled in from the local environment.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { selectReaders } from './readers.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT_ROOT = join(HERE, '..', '..');

// Steps that are not run here, per job, each with its reason. An entry that names no step of the workflow is an error (a stale entry).
export const SKIP = {
  lint: {
    'Start clock': 'CI timing record only',
    'Checkout': 'this check makes its own clean checkout of HEAD',
    'Set up Node': "uses the host's Node",
    'Install pnpm': "uses the host's pnpm",
    'Locate pnpm store': 'cache plumbing',
    'Cache pnpm store': 'cache plumbing; the host store is shared',
    'Install (lockfile frozen, lifecycle scripts blocked)': 'this check runs the same install itself, in its checkout',
    'Install the pinned Compose (infra/deploy/compose-version)': "the installing is the operator's, done once; the next step still checks the pin",
    'Record timing': 'CI timing record only',
    'Upload CI timing': 'CI timing record only',
    'Job report': 'CI timing record only',
  },
  cairn: {
    'Checkout': 'this check makes its own clean checkout of HEAD',
    'Detect path changes': 'infra/ci/cairn-changes.sh runs here with the anchor rule off (a local run has no last green run)',
    'Set up Python': "uses the host's python3",
    'Set up Node': "uses the host's Node",
  },
  guard: {
    'Checkout': 'this check makes its own clean checkout of HEAD',
  },
  // POLY-184 A1: the image job. Only the build, the route count and the built-image check run here (no push, no login: image.sh build is CI's own code path).
  image: {
    'Start clock': 'CI timing record only',
    'Checkout': 'this check makes its own clean checkout of HEAD',
    'Set up Node': "uses the host's Node",
    'Install pnpm': "uses the host's pnpm",
    'Locate pnpm store': 'cache plumbing',
    'Cache pnpm store': 'cache plumbing; the host store is shared',
    'Install (lockfile frozen, lifecycle scripts blocked)': 'this check runs the same install itself, in its checkout',
    'Install the pinned Compose (infra/deploy/compose-version)': "the installing is the operator's; the image steps run here use plain docker",
    'The running Compose is the pinned one (fails on any other)': "lint's own step checks the pin; the image steps run here use plain docker",
    'Install Trivy': 'Trivy scans are not run locally in this loop (install-trivy.sh is Linux-only and uses sudo)',
    'Trivy scan of the local image (fixable critical/high, secrets)': 'Trivy scans are not run locally in this loop; CI runs them',
    'Build the Postgres and Caddy derivatives': 'left to CI in this loop',
    'Trivy scan of the Postgres and Caddy derivatives': 'Trivy scans are not run locally in this loop; CI runs them',
    'Build the tools image': 'left to CI in this loop',
    'Trivy scan of the tools image': 'Trivy scans are not run locally in this loop; CI runs them',
    'Container tests (SHOW, archive_command, secret modes, Caddy headers, database stage)': 'container suites are left to CI in this loop',
    'Record timing': 'CI timing record only',
    'Upload CI timing': 'CI timing record only',
    'Job report': 'CI timing record only',
  },
};
// The suite step the record's skip binds to (record-format.md): its recorded command is the one pre-pr ran, with the finish tier appended.
const SUITE_STEP = 'Run cairn Python suite';
// The image job runs only these steps here; any other step of it is refused by name (a push or login step added to the job never runs on this machine).
const RUN_ONLY = { image: new Set(['Build the image (local, no push)', 'Sign-in route count from the source list (the image check\'s expected value; POLY-186)', 'Built-image check (no package manager, non-root)']) };
const IMAGE_BUILD_STEP = 'Build the image (local, no push)';
const IMAGE_CHECK_STEP = 'Built-image check (no package manager, non-root)';
/** The content id (`sha256:…`) a local tag points at now, or '' when it names no image. */
export function imageIdOf(tag) {
  const r = spawnSync('docker', ['image', 'inspect', '--format', '{{.Id}}', tag], { encoding: 'utf8', timeout: 30000 });
  const id = r.status === 0 ? r.stdout.trim() : '';
  return /^sha256:[0-9a-f]{64}$/.test(id) ? id : '';
}
export const NOT_RUN_ALWAYS = ['Trivy scans', 'Postgres, Caddy and tools image builds', 'image container tests', 'backup container tests'];
// The one step whose body is replaced: CI's runner downloads the linux build, this host needs its own. Same pin file, same sha256 check.
const GITLEAKS_STEP = 'gitleaks over the PR range (C-82)';
// CI's own invocation line; the local scan is allowed only while CI's line is exactly this, so a change to CI's arguments cannot leave it behind.
const GITLEAKS_CI_LINE = '"$RUNNER_TEMP/gl/gitleaks" git --redact --no-banner --log-opts "${BASE}..HEAD" .';
export const SUBSTITUTE = {
  lint: { actionlint: "downloads the pinned actionlint for this host's platform (infra/ci/actionlint.json), same version and sha256 check as CI" },
  // The finish tier is the cairn suite's own declared tier for a full run (run_tests.py refuses an un-tiered one). Only this one flag is added, and only to
  // this exact command: any other body for the step is refused, so nothing else is swallowed.
  // The secret scan: CI downloads a Linux build, so the operator's own gitleaks on PATH runs the same command, at the version of the step's own `V=` line.
  guard: { [GITLEAKS_STEP]: { kind: 'gitleaks', why: "runs the PATH gitleaks, only at the step's own V= pin, with CI's exact arguments, in the clean checkout, GITLEAKS_* removed" } },
  cairn: { 'Run cairn Python suite': { expect: 'python3 scripts/cairn/run_tests.py', append: ' --gate finish', why: 'runs at the declared finish tier (run_tests.py refuses an un-tiered full run)' } },
};
const DEFAULT_JOBS = ['lint', 'cairn', 'guard'];

class Refusal extends Error {}

const parseArgs = (argv) => {
  const a = { plan: false, install: true, jobs: DEFAULT_JOBS };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    const val = () => { if (i + 1 >= argv.length) throw new Refusal(`${k} needs a value`); i += 1; return argv[i]; };
    if (k === '--plan') a.plan = true;
    else if (k === '--no-install') a.install = false;
    else if (k === '--readers') a.readers = true;
    else if (k === '--no-image') a.noImage = true;
    else if (k === '--changed') a.changed = val().split(',').map((x) => x.trim()).filter(Boolean);
    else if (k === '--keys') a.keys = val();
    else if (k === '--cairn-run') a.cairnRun = val();
    else if (k === '--workflow') a.workflow = val();
    else if (k === '--repo') a.repo = val();
    else if (k === '--jobs') a.jobs = val().split(',').filter(Boolean);
    else throw new Refusal(`unknown argument ${k}`);
  }
  if (a.cairnRun !== undefined && !['true', 'false', 'ledger'].includes(a.cairnRun)) throw new Refusal(`--cairn-run must be true, false or ledger (got ${a.cairnRun})`);
  return a;
};

/** `if:` -> true/false; throws Refusal on anything outside the grammar. */
export function evalIf(expr, keys, cairnRun) {
  if (expr === undefined || expr === null) return true;
  if (typeof expr !== 'string') throw new Refusal(`an if: that is not a string (${JSON.stringify(expr)})`);
  let any = false;
  const term = (t) => {
    let m;
    if (t === 'always()') return true;
    if ((m = /^needs\.changes\.outputs\.([a-z0-9_]+) (==|!=) 'true'$/.exec(t))) return keys.has(m[1]) === (m[2] === '==');
    if ((m = /^steps\.changes\.outputs\.run == '(true|false|ledger)'$/.exec(t))) return cairnRun === m[1];
    throw new Refusal(`an if: the evaluator cannot read: ${expr}`);
  };
  for (const part of expr.split('||')) {
    // every term is read, so an unreadable one refuses even when the answer is already known
    const all = part.split('&&').map((t) => term(t.trim()));
    any = any || all.every(Boolean);
  }
  return any;
}

const EXPR = /\$\{\{([^}]*)\}\}/g;
const BASE_EXPR = 'github.event.pull_request.base.sha || inputs.base';
const HEAD_EXPR = 'github.event.pull_request.head.sha || github.sha';
/** Resolve the only two expressions ci.yml's lint/cairn/guard env use; refuse the rest by name. */
export function resolveEnv(env, ctx) {
  const out = {};
  for (const [k, v] of Object.entries(env ?? {})) {
    out[k] = String(v).replace(EXPR, (_all, inner) => {
      const e = inner.trim();
      if (e === 'runner.temp') return ctx.runnerTemp;
      if (e === BASE_EXPR) return ctx.mergeBase;
      if (e === HEAD_EXPR) return ctx.head;
      const so = /^steps\.([\w-]+)\.outputs\.([\w-]+)$/.exec(e);
      if (so) return `\u0001${so[1]}.${so[2]}\u0001`; // filled in when the step that sets it has run
      throw new Refusal(`env ${k} holds \${{ ${e} }}, which this check will not resolve (nothing is filled in from the local environment)`);
    });
  }
  return out;
}

/** The plan: one row per step of each listed job, or a Refusal list. */
export function makePlan(workflowText, { jobs, keys, cairnRun, validateSkip, ctx }) {
  const wf = parse(workflowText);
  const rows = [];
  const refused = [];
  const reasons = [];
  for (const job of jobs) {
    const j = wf?.jobs?.[job];
    if (!j) { refused.push(`job ${job} is not in the workflow`); continue; }
    const steps = j.steps ?? [];
    const names = new Set(steps.map((s, i) => s.name ?? `#${i}`));
    if (validateSkip) {
      for (const n of [...Object.keys(SKIP[job] ?? {}), ...Object.keys(SUBSTITUTE[job] ?? {})]) {
        if (!names.has(n)) refused.push(`the SKIP entry "${n}" of job ${job} is not a step of the workflow (a stale entry: rename it or delete it)`);
      }
    }
    let jobEnv;
    try { jobEnv = resolveEnv(j.env, ctx); } catch (e) { refused.push(`job ${job}: ${e.message}`); jobEnv = {}; }
    steps.forEach((s, i) => {
      const name = s.name ?? `#${i}`;
      const skipReason = SKIP[job]?.[name];
      if (skipReason !== undefined) { rows.push({ cls: 'skip', job, name, why: skipReason }); reasons.push(`skip  ${job}: ${name}: ${skipReason}`); return; }
      try {
        if (s.uses) throw new Refusal('a `uses:` step that is not in SKIP');
        if (RUN_ONLY[job] && !RUN_ONLY[job].has(name)) throw new Refusal('a step of this job that is neither in SKIP nor one of the steps it is allowed to run here');
        if (typeof s.run !== 'string') throw new Refusal('a step with neither `run:` nor a classified `uses:`');
        if (s.run.includes('${{')) throw new Refusal('a `${{ }}` in the run body');
        const isGitleaks = SUBSTITUTE[job]?.[name]?.kind === 'gitleaks';
        const env = isGitleaks ? {} : resolveEnv(s.env, ctx); // that step's env (event, base) feeds CI's download-and-range code, none of which runs here
        const on = evalIf(s.if, keys, cairnRun);
        if (!on) { rows.push({ cls: 'skip', job, name, why: 'its if: is false for these change keys' }); reasons.push(`skip  ${job}: ${name}: its if: is false for these change keys`); return; }
        const sub = SUBSTITUTE[job]?.[name];
        let run = s.run;
        let subText;
        let gitleaks;
        if (sub?.kind === 'gitleaks') {
          const lines = s.run.split('\n').map((l) => l.trim());
          const pins = lines.map((l) => /^V=(\d+\.\d+\.\d+)$/.exec(l)?.[1]).filter(Boolean);
          if (pins.length !== 1) throw new Refusal(`the step needs exactly one \`V=<x.y.z>\` line (found ${pins.length}); the local scan takes its version from it`);
          if (lines.filter((l) => l === GITLEAKS_CI_LINE).length !== 1) throw new Refusal(`the step's gitleaks invocation is not exactly \`${GITLEAKS_CI_LINE}\`; update pre-pr with the change to CI's arguments`);
          gitleaks = { pin: pins[0], range: `${ctx.mergeBase}..HEAD` };
          run = `gitleaks git --redact --no-banner --log-opts "${gitleaks.range}" .`;
          subText = `sub: ${run} (gitleaks ${gitleaks.pin} only)`;
          reasons.push(`sub   ${job}: ${name}: ${sub.why}`);
        } else if (typeof sub === 'object') {
          if (s.run.trim() !== sub.expect) throw new Refusal(`the command of this step is not \`${sub.expect}\` any more; the finish-tier flag is added to that exact command only`);
          run = `${s.run.trim()}${sub.append}`;
          subText = `sub: ${run}`;
          reasons.push(`sub   ${job}: ${name}: ${sub.why}`);
        } else if (sub) {
          subText = `sub: ${sub}`;
          reasons.push(`sub   ${job}: ${name}: ${sub}`);
        }
        rows.push({ cls: 'run', job, name, id: s.id, run, env: { ...jobEnv, ...env }, substitute: typeof sub === 'string', gitleaks, subText });
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        rows.push({ cls: 'refuse', job, name });
        refused.push(`${job}: step "${name}" refused: ${e.message}`);
      }
    });
  }
  return { rows, refused, reasons };
}

const sh = (cmd, args, opt = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opt });
const git = (repo, ...args) => sh('git', ['-C', repo, ...args]);

/** Where the downloaded tarballs are kept: the user's cache directory, never the shared temporary directory. */
export function actionlintCacheDir() {
  const base = process.env.XDG_CACHE_HOME || (process.platform === 'darwin' ? join(homedir(), 'Library', 'Caches') : join(homedir(), '.cache'));
  return join(base, 'polycarpic', 'actionlint');
}

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const curlDownload = (url, dest) => {
  const dl = sh('curl', ['-fsSL', '-o', dest, url]);
  if (dl.status !== 0) throw new Error(`actionlint download failed: ${dl.stderr}`);
};

/**
 * The pinned actionlint binary. Only the tarball is cached; its sha256 is checked against the pin on every run, a cached file that does not match is
 * discarded and downloaded again, and the binary is unpacked into this run's own scratch directory, so nothing unchecked is ever run.
 */
export function prepareActionlint(pinFile, { cacheDir = actionlintCacheDir(), scratch, download = curlDownload, platformKey } = {}) {
  const pin = JSON.parse(readFileSync(pinFile, 'utf8'));
  const plat = process.platform === 'darwin' ? 'darwin' : process.platform === 'linux' ? 'linux' : process.platform;
  const arch = process.arch === 'x64' ? 'amd64' : process.arch;
  const key = platformKey ?? `${plat}_${arch}`;
  const want = pin.sha256?.[key];
  if (!want) throw new Error(`infra/ci/actionlint.json has no sha256 for ${key}; add the platform's entry from the release's checksums file`);
  mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  const tgz = join(cacheDir, `actionlint-${pin.version}-${key}.tgz`);
  if (!(existsSync(tgz) && sha256(tgz) === want)) {
    rmSync(tgz, { force: true });
    const part = `${tgz}.${process.pid}.part`;
    download(`https://github.com/rhysd/actionlint/releases/download/v${pin.version}/actionlint_${pin.version}_${key}.tar.gz`, part);
    const got = sha256(part);
    if (got !== want) { rmSync(part, { force: true }); throw new Error(`actionlint sha256 mismatch for ${key}: pinned ${want}, downloaded ${got}`); }
    renameSync(part, tgz);
  }
  mkdirSync(scratch, { recursive: true });
  const x = sh('tar', ['-xzf', tgz, '-C', scratch, 'actionlint']);
  if (x.status !== 0) throw new Error(`actionlint unpack failed: ${x.stderr}`);
  const bin = join(scratch, 'actionlint');
  chmodSync(bin, 0o755);
  return bin;
}

/** The `run=` value cairn-changes.sh wrote; a missing or unreadable line is a refusal, never `false`. */
export function readCairnRun(text) {
  const m = /^run=(true|false|ledger)$/m.exec(text);
  if (!m) throw new Refusal('cairn-changes.sh wrote no run=true|false|ledger line; refusing to read that as run=false');
  return m[1];
}

const tail = (file, n) => { try { return readFileSync(file, 'utf8').split('\n').slice(-n).join('\n'); } catch { return ''; } };

/** One step in the checkout; resolves {ok, secs}. Output goes to the group's log file. */
function runStep(step, env, cwd, log) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const out = createWriteStream(log, { flags: 'a' });
    out.write(`\n===== ${step.job}: ${step.name} =====\n`);
    let child;
    if (step.gitleaks) {
      const { pin, range } = step.gitleaks;
      const fail = (m) => { out.write(`${m}\n`); out.end(() => resolve({ ok: false, secs: (Date.now() - t0) / 1000 })); };
      if (range.startsWith('..')) return fail('pre-pr: the merge base with origin/main is unknown, so the secret scan has no range; run `git fetch origin main`');
      const v = spawnSync('gitleaks', ['version'], { cwd, env, encoding: 'utf8' });
      if (v.error || v.status !== 0) return fail(`pre-pr: gitleaks is not on PATH (or does not run); the secret scan needs gitleaks ${pin} exactly (the V= line of ci.yml's step). It is never skipped and never downloaded here.`);
      const have = String(v.stdout).trim().replace(/^v/, '');
      if (have !== pin) return fail(`pre-pr: the secret scan needs gitleaks ${pin} exactly (the V= line of ci.yml's step); installed: ${have || '(no version printed)'}`);
      const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('GITLEAKS_')));
      child = spawn('gitleaks', ['git', '--redact', '--no-banner', '--log-opts', range, '.'], { cwd, env: clean, stdio: ['ignore', 'pipe', 'pipe'] });
    } else if (step.substitute) {
      try {
        const bin = prepareActionlint(join(cwd, 'infra', 'ci', 'actionlint.json'), { scratch: join(dirname(log), 'actionlint-bin') });
        child = spawn(bin, [], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        out.write(`${e.message}\n`);
        out.end(() => resolve({ ok: false, secs: (Date.now() - t0) / 1000 }));
        return;
      }
    } else {
      child = spawn('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    }
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    child.on('error', (e) => { out.write(`${e.message}\n`); });
    child.on('close', (code) => out.end(() => resolve({ ok: code === 0, code, secs: (Date.now() - t0) / 1000 })));
  });
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const keysFromArg = a.keys !== undefined ? new Set(a.keys.split(',').map((k) => k.trim()).filter(Boolean)) : undefined;

  if (a.readers) {
    const repo = a.repo ?? SCRIPT_ROOT;
    for (const f of selectReaders(repo, a.changed ?? [])) console.log(f);
    return;
  }

  if (a.plan) {
    const wfPath = a.workflow ?? join(a.repo ?? SCRIPT_ROOT, '.github', 'workflows', 'ci.yml');
    const ctx = { runnerTemp: '<runner.temp>', mergeBase: '<merge-base>', head: '<head>' };
    const p = makePlan(readFileSync(wfPath, 'utf8'), { jobs: a.jobs, keys: keysFromArg ?? new Set(), cairnRun: a.cairnRun ?? 'false', validateSkip: true, ctx });
    for (const r of p.rows) console.log(`${r.cls}\t${r.job}\t${r.name}${r.why ? `\t${r.why}` : r.subText ? `\t${r.subText}` : ''}`);
    for (const l of p.reasons) console.error(l);
    for (const l of p.refused) console.error(`refused: ${l}`);
    process.exit(p.refused.length ? 2 : 0);
  }

  const repo = a.repo ?? sh('git', ['-C', process.cwd(), 'rev-parse', '--show-toplevel']).stdout.trim();
  if (!repo) throw new Refusal('not inside a git repository');
  const head = git(repo, 'rev-parse', 'HEAD').stdout.trim();
  if (!head) throw new Refusal('the repository has no HEAD commit');
  const dirty = git(repo, 'status', '--porcelain').stdout.trim();
  console.log(dirty
    ? `pre-pr: the working tree has uncommitted or untracked changes; this checks the committed HEAD ${head.slice(0, 8)} and they are NOT checked`
    : `pre-pr: checking the committed HEAD ${head.slice(0, 8)} in a clean checkout`);

  // POLY-184 A4: a record of an earlier run is removed first, so a run that ends without the suite passing leaves none.
  const absGitDir = git(repo, 'rev-parse', '--absolute-git-dir').stdout.trim();
  const recordFile = absGitDir ? join(absGitDir, 'pre-pr-record.json') : '';
  if (recordFile) rmSync(recordFile, { force: true });
  const topLevel = git(repo, 'rev-parse', '--show-toplevel').stdout.trim();

  const scratch = mkdtempSync(join(tmpdir(), `polycarpic-pre-pr-${head.slice(0, 8)}-`));
  const checkout = join(scratch, 'checkout');
  let made = false;
  const cleanup = () => {
    if (made) { git(repo, 'worktree', 'remove', '--force', checkout); git(repo, 'worktree', 'prune'); }
    rmSync(scratch, { recursive: true, force: true });
  };
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup(); process.exit(130); });
  let code = 1;
  try {
    const add = git(repo, 'worktree', 'add', '--detach', checkout, head);
    if (add.status !== 0) throw new Refusal(`git worktree add failed: ${add.stderr}`);
    made = true;

    // The base the diff is taken against, and the change keys CI's `changes` job would compute from it.
    let mergeBase = '';
    const mb = git(repo, 'merge-base', 'origin/main', head);
    if (mb.status === 0) mergeBase = mb.stdout.trim();
    let keys = keysFromArg;
    let cairnRun = a.cairnRun;
    if (!keys || cairnRun === undefined) {
      if (!mergeBase) throw new Refusal('origin/main was not found: run `git fetch origin main` first (the change keys come from the diff against it)');
      if (!keys) {
        const diff = git(repo, 'diff', '--no-renames', '-z', '--name-only', mergeBase, head);
        if (diff.status !== 0) throw new Refusal(`git diff failed: ${diff.stderr}`);
        const ch = sh('node', [join(checkout, 'infra', 'ci', 'changes.mjs')], { input: diff.stdout, cwd: checkout });
        if (ch.status !== 0) throw new Refusal(`changes.mjs failed (an empty diff fails closed): ${ch.stderr.trim()}`);
        keys = new Set(ch.stdout.split('\n').map((l) => /^([a-z0-9_]+)=true$/.exec(l.trim())?.[1]).filter(Boolean));
      }
      if (cairnRun === undefined) {
        const go = join(scratch, 'cairn-output');
        writeFileSync(go, '');
        const r = sh('bash', [join(checkout, 'infra', 'ci', 'cairn-changes.sh')], { cwd: checkout, env: { ...process.env, EVENT_NAME: 'pull_request', BASE: mergeBase, ANCHOR: '0', GITHUB_OUTPUT: go } });
        if (r.status !== 0) throw new Refusal(`cairn-changes.sh failed: ${r.stderr.trim()}`);
        cairnRun = readCairnRun(readFileSync(go, 'utf8'));
      }
    }
    console.log(`pre-pr: change keys on: ${[...keys].sort().join(', ') || 'none'}; cairn run=${cairnRun}`);

    const runnerTemp = join(scratch, 'runner-temp');
    mkdirSync(runnerTemp, { recursive: true });
    const wfPath = a.workflow ?? join(checkout, '.github', 'workflows', 'ci.yml');
    // POLY-184 A1: the image steps run by default when the diff turns the image key on and Docker answers; --no-image skips them. Either way the job is planned,
    // so a new image step that cannot be classed is refused, and what did not run is named, never reported green.
    // The trigger is the image job's own `if:` in the workflow being run (CI's image job runs on image, node or backup), never a key list kept here.
    let imageKey = false;
    try { const ij = parse(readFileSync(wfPath, 'utf8'))?.jobs?.image; imageKey = ij ? evalIf(ij.if, keys, cairnRun) : false; } catch (e) { if (e instanceof Refusal) throw new Refusal(`job image: ${e.message}`); throw e; }
    let imageReason = '';
    if (!imageKey) imageReason = 'no-image-key';
    else if (a.noImage) imageReason = '--no-image';
    else if (spawnSync('docker', ['info'], { encoding: 'utf8', timeout: 30000 }).status !== 0) imageReason = 'docker-unavailable';
    const planJobs = imageKey && !a.jobs.includes('image') ? [...a.jobs, 'image'] : a.jobs;
    const plan = makePlan(readFileSync(wfPath, 'utf8'), { jobs: planJobs, keys, cairnRun, validateSkip: a.workflow === undefined, ctx: { runnerTemp, mergeBase, head } });
    if (plan.refused.length) {
      for (const l of plan.refused) console.error(`pre-pr: refused: ${l}`);
      code = 2;
      return;
    }

    if (a.install) {
      const t0 = Date.now();
      const log = join(scratch, 'install.log');
      const r = sh('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], { cwd: checkout, maxBuffer: 64 * 1024 * 1024 });
      writeFileSync(log, `${r.stdout}\n${r.stderr}`);
      if (r.status !== 0) { console.log(`pre-pr: pnpm install FAILED (log ${log})\n${tail(log, 30)}`); code = 1; return; }
      console.log(`pre-pr: pnpm install ok (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    }

    // POLY-184 A3: the tests that read a changed file by name (a pin test that reads a workflow as text). It only adds runs here; CI's own filters are unchanged.
    let changedFiles = a.changed;
    if (!changedFiles && mergeBase) {
      const d = git(repo, 'diff', '--no-renames', '-z', '--name-only', mergeBase, head);
      changedFiles = d.status === 0 ? d.stdout.split('\0').filter(Boolean) : [];
    }
    const readerTests = selectReaders(checkout, changedFiles ?? []);
    // When the plan already runs the whole tests/ci suite (a lint step whose command is `vitest run -c tests/ci/vitest.config.ts` with no file arguments), the selected
    // tests/ci files are not run a second time: one line says which step covers them. The selection itself is not narrowed (S10).
    const suiteStep = plan.rows.find((r) => r.cls === 'run' && /^pnpm exec vitest run (-c|--config) tests\/ci\/vitest\.config\.ts\s*$/.test(r.run.trim()));
    const readerCiAll = readerTests.filter((f) => f.startsWith('tests/ci/'));
    const readerCi = suiteStep ? [] : readerCiAll;
    // tests/layers and the top-level tests/infra files are run by the lint job's own steps here; the rest need a database or containers.
    // A tests/layers or top-level tests/infra file is subtracted only when the step that runs that whole directory is planned as run for these keys (those steps are gated);
    // otherwise it is named as not run, like the database and container readers.
    const planned = (re) => plan.rows.some((r) => r.cls === 'run' && re.test(r.run.trim()));
    // POLY-187 F14: a covering command is one LINE of the step (the real layers step has two: the map check, then the vitest run), never the whole body.
    const layersCovered = planned(/^pnpm exec vitest run tests\/layers$/m);
    const infraCovered = planned(/^pnpm exec vitest run (-c|--config) tests\/infra\/vitest\.config\.ts$/m);
    const readerOther = readerTests.filter((f) => !f.startsWith('tests/ci/')
      && !(layersCovered && f.startsWith('tests/layers/'))
      && !(infraCovered && /^tests\/infra\/[^/]+\.test\./.test(f)));
    console.log(readerTests.length ? `pre-pr: reader tests: ${readerTests.length}\n${readerTests.map((f) => `  ${f}`).join('\n')}` : 'pre-pr: reader tests: none');
    if (readerOther.length) console.log(`pre-pr: reader tests NOT run here (their own suites need a database, containers or the unit job's setup): ${readerOther.join(', ')}`);
    if (suiteStep && readerCiAll.length) console.log(`pre-pr: the ${readerCiAll.length} reader test(s) under tests/ci are covered by the step "${suiteStep.name}" (${suiteStep.job}), which runs the whole suite; they are not run twice`);
    if (readerCi.length && !a.install) console.log('pre-pr: reader tests NOT run (--no-install)');

    // This check is not CI: CI is never set, and an inherited one is dropped, so suites that must run on Linux in CI skip with their printed reason here.
    const { CI: _inheritedCi, ...hostEnv } = process.env;
    const baseEnv = {
      ...hostEnv, RUNNER_TEMP: runnerTemp, GITHUB_WORKSPACE: checkout,
      GITHUB_OUTPUT: join(scratch, 'github-output'), GITHUB_ENV: join(scratch, 'github-env'), GITHUB_STEP_SUMMARY: join(scratch, 'github-summary'),
    };
    for (const f of [baseEnv.GITHUB_OUTPUT, baseEnv.GITHUB_ENV, baseEnv.GITHUB_STEP_SUMMARY]) writeFileSync(f, '');
    if (mergeBase) baseEnv.TURBO_SCM_BASE = mergeBase;

    // One group per job, run at once; each group's steps run in order, and a failed step does not stop the rest: every failure is reported at the end.
    const failures = [];
    const results = new Map(); // `${job}\u0000${name}` -> 'ran-ok' | 'failed'
    const notRunImage = plan.rows.filter((x) => x.job === 'image' && x.cls === 'run').map((x) => x.name);
    if (imageKey && imageReason) console.log(`pre-pr: image NOT built or checked: ${imageReason}; not run: ${notRunImage.join('; ')}`);
    let builtImageId = '';
    await Promise.all(planJobs.filter((j) => j !== 'image' || !imageReason).map(async (job) => {
      let n = 0;
      const outFile = job === 'image' ? join(scratch, 'github-output-image') : baseEnv.GITHUB_OUTPUT; // the image job's step outputs are its own
      if (job === 'image') writeFileSync(outFile, '');
      const outputs = {};
      for (const r of plan.rows.filter((x) => x.job === job && x.cls === 'run')) {
        n += 1;
        const log = join(scratch, `${job}-${String(n).padStart(2, '0')}.log`); // one log per step: a failure shows its own output only
        writeFileSync(log, '');
        let res;
        let env = { ...baseEnv, ...(job === 'image' ? { GITHUB_OUTPUT: outFile } : {}), ...r.env };
        const missing = [];
        for (const [k, v] of Object.entries(env)) env[k] = String(v).replace(/\u0001([\w-]+\.[\w-]+)\u0001/g, (_m, key) => { if (outputs[key] === undefined) missing.push(key); return outputs[key] ?? ''; });
        if (missing.length) { writeFileSync(log, `pre-pr: step output ${missing.join(', ')} was never set by an earlier step, so this step is not run\n`); res = { ok: false, secs: 0 }; }
        else {
          // POLY-187 F11: every worktree builds the local tag polycarpic:ci, so another worktree's build between this build and its check would be the image checked. The check runs on the id this run's own build produced.
          let step = r;
          if (job === 'image' && r.name === IMAGE_CHECK_STEP && builtImageId) step = { ...r, run: r.run.split('polycarpic:ci').join(builtImageId) };
          res = await runStep(step, env, checkout, log);
          if (job === 'image' && r.name === IMAGE_BUILD_STEP && res.ok) builtImageId = imageIdOf('polycarpic:ci');
        }
        if (job === 'image' && r.id) for (const m of readFileSync(outFile, 'utf8').matchAll(/^([\w-]+)=(.*)$/gm)) outputs[`${r.id}.${m[1]}`] = m[2];
        results.set(`${job}\u0000${r.name}`, res.ok ? 'ran-ok' : 'failed');
        console.log(`  ${res.ok ? 'ok    ' : 'FAILED'} ${job}: ${r.name} (${res.secs.toFixed(0)}s)`);
        if (!res.ok) failures.push({ job, name: r.name, log, run: r.run });
      }
    }));
    if (readerCi.length && a.install) {
      const log = join(scratch, 'readers.log');
      writeFileSync(log, '');
      const run = `pnpm exec vitest run --config tests/ci/vitest.config.ts --exclude '.claude/**' ${readerCi.map((f) => "'" + f.split("'").join("'\\''") + "'").join(' ')}`;
      const res = await runStep({ job: 'readers', name: 'Tests that read a changed file', run }, { ...baseEnv }, checkout, log);
      console.log(`  ${res.ok ? 'ok    ' : 'FAILED'} readers: Tests that read a changed file (${res.secs.toFixed(0)}s)`);
      if (!res.ok) failures.push({ job: 'readers', name: 'Tests that read a changed file', log, run });
    }
    // The scratch directory (with every step's log) is removed when the run ends, so a failed step's whole log is copied to the cache directory first.
    const keepDir = failures.length ? join(dirname(actionlintCacheDir()), 'pre-pr-logs', `${head.slice(0, 8)}-${Date.now()}`) : '';
    if (keepDir) mkdirSync(keepDir, { recursive: true, mode: 0o700 });
    for (const f of failures) {
      const kept = join(keepDir, basename(f.log));
      try { copyFileSync(f.log, kept); } catch { /* the path below says so */ }
      console.log(`\npre-pr: step FAILED: ${f.job}: ${f.name}\npre-pr: full log: ${existsSync(kept) ? kept : '(could not be kept)'}\n${tail(f.log, 60)}`);
      if (/infra\/deploy\/compose-version/.test(f.run)) {
        const pin = existsSync(join(checkout, 'infra', 'deploy', 'compose-version')) ? readFileSync(join(checkout, 'infra', 'deploy', 'compose-version'), 'utf8').trim() : '(no pin file)';
        const have = sh('docker', ['compose', 'version', '--short']);
        console.log(`pre-pr: this step needs \`docker compose\` at exactly the pin infra/deploy/compose-version = ${pin}; installed: ${have.status === 0 ? have.stdout.trim() : 'none'}`);
      }
    }
    if (failures.length) console.log(`\npre-pr: ${failures.length} step(s) failed: ${failures.map((f) => `${f.job}: ${f.name}`).join('; ')}`);
    // POLY-184 A4: the record `scripts/cairn/pre_pr_record.py` reads (record-format.md). Written only by a default invocation, on a tree that was clean at the start, when the
    // cairn Python suite step ran and exited 0 and no earlier step of the cairn job failed; a failed step elsewhere does not stop it (`overall` says red).
    const statusOf = (r) => (r.cls === 'run' ? (results.get(`${r.job}\u0000${r.name}`) ?? 'not-run') : r.cls === 'skip' ? 'skipped' : 'not-run');
    const recSteps = plan.rows.map((r) => ({ job: r.job, name: r.name, command: r.cls === 'run' ? r.run : '', status: statusOf(r) }));
    const cairnSteps = recSteps.filter((r) => r.job === 'cairn');
    const suiteAt = cairnSteps.findIndex((r) => r.name === SUITE_STEP);
    const earlierOk = suiteAt >= 0 && cairnSteps.slice(0, suiteAt).every((r) => r.status === 'ran-ok' || r.status === 'skipped');
    const imageRan = imageKey && !imageReason && plan.rows.filter((x) => x.job === 'image' && x.cls === 'run').every((x) => results.get(`image\u0000${x.name}`) === 'ran-ok');
    if (recordFile && !dirty && a.workflow === undefined && a.repo === undefined && suiteAt >= 0 && cairnSteps[suiteAt].status === 'ran-ok' && earlierOk) {
      const rec = {
        schema: 1, commit: head, tree: git(repo, 'rev-parse', `${head}^{tree}`).stdout.trim(), toplevel: topLevel, written: new Date().toISOString(), steps: recSteps,
        image: imageRan ? 'ran-ok' : { status: 'not-run', reason: imageReason || 'a step failed' },
        overall: failures.length ? 'red' : 'green', not_run: imageReason ? [...NOT_RUN_ALWAYS, 'image build and check'] : NOT_RUN_ALWAYS,
      };
      const tmp = `${recordFile}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(rec, null, 2)}\n`, { mode: 0o600 });
      chmodSync(tmp, 0o600);
      renameSync(tmp, recordFile);
      console.log(`pre-pr: record written (${recordFile}): the cairn suite ran-ok on ${head.slice(0, 12)}`);
    }
    const later = [];
    if (keys.has('node')) later.push('unit');
    if (imageKey) later.push(imageRan ? 'image (Trivy scans, derivative builds, container tests)' : 'image');
    for (const [k, j] of [['db', 'db'], ['e2e', 'e2e'], ['provision', 'provision'], ['backup', 'backup job'], ['deploy', 'deploy-real']]) if (keys.has(k)) later.push(j);
    console.log(`pre-pr: left to CI${later.length ? `: ${later.join(', ')}` : ': nothing else'}`);
    code = failures.length ? 1 : 0;
    if (!failures.length) console.log(imageKey && imageReason ? `pre-pr: green (image NOT built or checked: ${imageReason})` : 'pre-pr: green');
  } finally {
    cleanup();
    process.exitCode = code;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => {
  console.error(`pre-pr: ${e instanceof Refusal ? e.message : e.stack ?? e}`);
  process.exit(e instanceof Refusal ? 2 : 1);
});
