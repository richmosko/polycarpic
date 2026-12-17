// POLY-229: the backup container suite (tests/infra/vitest.backup.config.ts) runs as SHARDS in the `backup` job, one runner each (the fixed subnets
// cannot collide across runners; each runner has its own globalSetup). `node infra/ci/backup-shards.mjs <n>` prints shard n's files, one per line.
// Every file of tests/infra/backup/*.test.ts is listed in exactly one shard; tests/ci/backup-shards.test.ts proves the lists against the disk, and
// the job's preflight runs it, so a new test file that no shard lists fails the job before any container starts.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIR = 'tests/infra/backup';
export const SHARDS = [
  ['drill-sc7.test.ts', 'fake-b2.test.ts'],
  ['drill-dr9.test.ts', 'slice0.test.ts'],
  ['drill.test.ts', 'uploader.test.ts'],
  ['drill-dr4.test.ts', 'ledger-check.test.ts', 'ledger-exists.test.ts'],
  ['backup.test.ts', 'ledger-read.test.ts', 'restore.test.ts', 'roundtrip.test.ts'],
];
export const SHARD_COUNT = SHARDS.length;

export function filesOf(n) {
  const list = SHARDS[n - 1];
  if (!Number.isInteger(n) || !list) throw new Error(`no backup shard ${n} (1..${SHARD_COUNT})`);
  return list.map((f) => `${DIR}/${f}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(fileURLToPath(import.meta.url), '..', '..', '..');
  const onDisk = readdirSync(join(root, DIR)).filter((f) => f.endsWith('.test.ts'));
  const listed = SHARDS.flat();
  const stray = onDisk.filter((f) => !listed.includes(f));
  if (stray.length) { console.error(`backup test file(s) in no shard: ${stray.join(', ')} (add them to infra/ci/backup-shards.mjs)`); process.exit(1); }
  try { console.log(filesOf(Number(process.argv[2])).join('\n')); } catch (e) { console.error(e.message); process.exit(1); }
}
