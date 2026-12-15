// POLY-229: the backup container suite runs as matrix shards of the `backup` job (infra/ci/backup-shards.mjs). A test file must be in exactly one
// shard; this preflight fails when one is in none or in two, and pins the matrix of ci.yml to the shard count.
// Runs alone: pnpm vitest run --config tests/ci/vitest.config.ts tests/ci/backup-shards.test.ts --exclude '.claude/**'
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ci, node, ROOT, steps, wf } from './helpers.ts';

const DISK = readdirSync(join(ROOT, 'tests/infra/backup')).filter((f) => f.endsWith('.test.ts')).map((f) => `tests/infra/backup/${f}`).sort();
const mod = async (): Promise<any> => import(pathToFileURL(ci('backup-shards.mjs')).href);
const w = wf('ci.yml');

describe('backup shards: a partition of tests/infra/backup', () => {
  it('every test file on disk is in exactly one shard, and nothing listed is missing  [red for a file in none, in two, or gone]', async () => {
    const { filesOf, SHARD_COUNT } = await mod();
    const all: string[] = Array.from({ length: SHARD_COUNT }, (_, i) => filesOf(i + 1)).flat();
    expect([...all].sort()).toEqual(DISK);
    expect(new Set(all).size).toBe(all.length);
  });
  it('the drill is in three files and no shard carries more than two of them  [red if: the drill files pile into one shard]', async () => {
    const { filesOf, SHARD_COUNT } = await mod();
    const per: number[] = Array.from({ length: SHARD_COUNT }, (_, i) => filesOf(i + 1).filter((f: string) => /\/drill[^/]*\.test\.ts$/.test(f)).length);
    expect(per.reduce((x, y) => x + y, 0)).toBe(3);
    expect(Math.max(...per)).toBeLessThanOrEqual(2);
  });
  it('the command line fails on a shard number out of range, and prints one shard\'s files otherwise', async () => {
    const { filesOf, SHARD_COUNT } = await mod();
    const ok = node('backup-shards.mjs', { args: ['1'] });
    expect(ok.code).toBe(0);
    expect(ok.stdout.trim().split('\n')).toEqual(filesOf(1));
    for (const n of ['0', String(SHARD_COUNT + 1), 'x']) expect(node('backup-shards.mjs', { args: [n] }).code, n).toBe(1);
  });
});

describe('the backup job is a matrix of those shards', () => {
  const j = w.jobs.backup as { strategy?: { 'fail-fast'?: boolean; matrix?: { shard?: number[] } }; ['timeout-minutes']?: number };
  it('matrix shard is 1..SHARD_COUNT, not fail-fast; each shard has a cap of 15 minutes or less  [red if: a shard is dropped, or the cap grows]', async () => {
    const { SHARD_COUNT } = await mod();
    expect(j.strategy?.matrix?.shard).toEqual(Array.from({ length: SHARD_COUNT }, (_, i) => i + 1));
    expect(j.strategy?.['fail-fast']).toBe(false);
    expect(j['timeout-minutes']).toBeLessThanOrEqual(15);
  });
  it('the preflight runs this file before the container steps; the suite step reads the shard from the matrix; each shard uploads its own timing artifact', () => {
    const ss = steps(w.jobs.backup!);
    const at = (re: RegExp) => ss.findIndex((s) => re.test(`${s.run ?? ''}`));
    expect(at(/tests\/ci\/backup-shards\.test\.ts/)).toBeGreaterThan(-1);
    expect(at(/tests\/ci\/backup-shards\.test\.ts/)).toBeLessThan(at(/vitest\.backup\.config\.ts/));
    const run = ss[at(/vitest\.backup\.config\.ts/)]!;
    expect(run.env?.BACKUP_SHARD).toBe('${{ matrix.shard }}');
    expect(run.run).toMatch(/backup-shards\.mjs "\$BACKUP_SHARD"/);
    expect(ss.find((s) => /upload-artifact/.test(s.uses ?? ''))!.with?.name).toBe('ci-test-runs-backup-${{ matrix.shard }}');
  });
});
