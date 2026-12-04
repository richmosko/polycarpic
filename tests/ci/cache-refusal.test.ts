// POLY-184 B3 (refused for this loop) and seceng's S15 to S18 (process/cairn/reviews/POLY-184/security-conditions.md): the pins that stop a later loop
// adding a build cache quietly. They hold today; each is shown red on a mutant by its own control below (a text fault the pin must see).
//   S15 build.yml: no cache restored anywhere, no-cache on every build-push-action, never calls `image.sh build`.
//   S16 `image.sh build` keeps `--no-cache --pull` and reads no cache variable (run with a stub docker: no container).
//   S17 a ci.yml job that restores a cache holds contents: read and nothing else (no secret, no id-token).
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/cache-refusal.test.ts --exclude '.claude/**'
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ROOT, ci, steps, wfText, type Workflow } from './helpers.ts';

const CACHE_WORDS = /cache-from|cache-to|type=gha|type=registry|type=local|actions\/cache|--cache-from|--cache-to|BUILDKIT_INLINE_CACHE|TRIVY_CACHE|trivy-db/;
/** Faults in a workflow text that would restore a cache in the release workflow. */
function buildYmlFaults(text: string): string[] {
  const out: string[] = [];
  const code = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'); // comments may say "no cache"
  for (const m of code.matchAll(new RegExp(CACHE_WORDS, 'g'))) out.push(`cache word: ${m[0]}`);
  const w = parse(text) as Workflow;
  let builds = 0;
  for (const [id, j] of Object.entries(w.jobs))
    for (const s of steps(j)) {
      if (/docker\/build-push-action/.test(s.uses ?? '')) {
        builds += 1;
        if (String(s.with?.['no-cache']) !== 'true') out.push(`${id}: a build-push-action step without no-cache: true (${s.name})`);
      }
      if (/infra\/ci\/image\.sh\s+build\b/.test(s.run ?? '')) out.push(`${id}: calls image.sh build (${s.name})`);
    }
  if (builds !== 4) out.push(`expected the four release builds, found ${builds}`);
  return out;
}
const real = wfText('build.yml');

describe('S15 build.yml restores nothing and never calls image.sh build', () => {
  it('the real file has no fault  [red if: a cache is added, a build loses no-cache, or the release job calls image.sh build]', () => expect(buildYmlFaults(real)).toEqual([]));
  const withLine = (after: RegExp, extra: string) => real.replace(after, (m) => `${m}\n${extra}`);
  it('control: cache-from on a build is seen', () => expect(buildYmlFaults(withLine(/^\s+no-cache: true$/m, '          cache-from: type=gha')).length).toBeGreaterThan(0));
  it('control: an actions/cache step is seen', () => expect(buildYmlFaults(real.replace('steps:', 'steps:\n      - uses: actions/cache@x')).length).toBeGreaterThan(0));
  it('control: no-cache turned off on one build is seen', () => expect(buildYmlFaults(real.replace('no-cache: true', 'no-cache: false')).join()).toMatch(/without no-cache/));
  it('control: a step calling image.sh build is seen', () => expect(buildYmlFaults(real.replace('steps:', 'steps:\n      - name: x\n        run: bash infra/ci/image.sh build')).join()).toMatch(/calls image\.sh build/));
  it('control: a registry cache option in a run body is seen', () => expect(buildYmlFaults(real.replace('steps:', 'steps:\n      - run: docker buildx build --cache-to type=registry,ref=x .')).length).toBeGreaterThan(0));
  it('control: a Trivy database cache is seen', () => expect(buildYmlFaults(real.replace('steps:', 'steps:\n      - run: echo TRIVY_CACHE_DIR=x')).length).toBeGreaterThan(0));
});

describe('S16 image.sh build keeps --no-cache --pull and reads no cache variable', () => {
  const src = readFileSync(ci('image.sh'), 'utf8');
  const buildArm = (s: string) => /^  build\)\n([\s\S]*?)^    ;;/m.exec(s)?.[1] ?? '';
  it('the source: the docker build line carries both flags, and the arm names no cache env or flag  [red if: a cache is made the default]', () => {
    const a = buildArm(src);
    expect(a).toMatch(/docker build[^\n]*--no-cache[^\n]*--pull|docker build[^\n]*--pull[^\n]*--no-cache/);
    expect(a).not.toMatch(/cache-from|cache-to|CACHE_|_CACHE|BUILDKIT|buildx/);
  });
  it('control: an arm with cache-from is seen', () => expect(buildArm(src.replace('docker build --no-cache', 'docker build --cache-from x --no-cache'))).toMatch(/cache-from/));
  it('run with a stub docker and no cache variable: the argument list holds --no-cache and --pull and no cache option  [red if: the default drops them]', () => {
    const d = mkdtempSync(join(tmpdir(), 'poly184-s16-'));
    mkdirSync(join(d, 'bin'));
    mkdirSync(join(d, 'infra', 'release'), { recursive: true });
    writeFileSync(join(d, 'infra', 'release', 'images.env'), '');
    writeFileSync(join(d, 'bin', 'docker'), `#!/bin/sh\necho "$@" >> "${d}/args"\n`);
    chmodSync(join(d, 'bin', 'docker'), 0o755);
    const r = spawnSync('bash', [ci('image.sh'), 'build'], { cwd: d, encoding: 'utf8', env: { PATH: `${join(d, 'bin')}:${process.env.PATH ?? ''}`, HOME: process.env.HOME ?? '', GIT_COMMIT: 'a'.repeat(40) } });
    expect(r.status, r.stderr).toBe(0);
    const args = readFileSync(join(d, 'args'), 'utf8');
    expect(args).toMatch(/\bbuild\b/);
    expect(args).toMatch(/--no-cache/);
    expect(args).toMatch(/--pull/);
    expect(args).not.toMatch(/cache-from|cache-to/);
  });
  it('control: the same run with a cache environment set still builds with --no-cache (no variable is read)', () => {
    const d = mkdtempSync(join(tmpdir(), 'poly184-s16b-'));
    mkdirSync(join(d, 'bin'));
    mkdirSync(join(d, 'infra', 'release'), { recursive: true });
    writeFileSync(join(d, 'infra', 'release', 'images.env'), '');
    writeFileSync(join(d, 'bin', 'docker'), `#!/bin/sh\necho "$@" >> "${d}/args"\n`);
    chmodSync(join(d, 'bin', 'docker'), 0o755);
    const env = { PATH: `${join(d, 'bin')}:${process.env.PATH ?? ''}`, HOME: process.env.HOME ?? '', GIT_COMMIT: 'a'.repeat(40), CACHE_FROM: 'type=gha', DOCKER_BUILD_CACHE: '1', BUILDKIT_CACHE: '1' };
    expect(spawnSync('bash', [ci('image.sh'), 'build'], { cwd: d, encoding: 'utf8', env }).status).toBe(0);
    const args = readFileSync(join(d, 'args'), 'utf8');
    expect(args).toMatch(/--no-cache/);
    expect(args).not.toMatch(/gha|cache-from/);
  });
});

/** Jobs of a ci.yml that restore a cache (other than the pnpm store) yet hold more than contents: read, a secret or id-token. */
function cacheJobFaults(w: Workflow): string[] {
  const out: string[] = [];
  for (const [id, j] of Object.entries(w.jobs)) {
    const text = JSON.stringify(j);
    const buildCache = /cache-from|cache-to|type=gha/.test(text);
    if (!buildCache) continue;
    const perms = j.permissions ?? {};
    if (Object.keys(perms).some((k) => k !== 'contents') || perms.contents !== 'read') out.push(`${id}: a build-cache job holds permissions beyond contents: read`);
    if (/secrets\./.test(text)) out.push(`${id}: a build-cache job reads a secret`);
  }
  return out;
}
describe('S17 a ci.yml job that restores a build cache holds contents: read only', () => {
  const w = parse(wfText('ci.yml')) as Workflow;
  it('the real ci.yml  [red if: a cache is added to a job with more rights]', () => expect(cacheJobFaults(w)).toEqual([]));
  it('control: a cache job with id-token is seen', () => {
    const m = JSON.parse(JSON.stringify(w)) as Workflow;
    m.jobs.image!.permissions = { contents: 'read', 'id-token': 'write' };
    m.jobs.image!.steps!.push({ name: 'x', run: 'docker build --cache-from type=gha .' });
    expect(cacheJobFaults(m)).toHaveLength(1);
  });
});
