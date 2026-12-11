// POLY-214: the db battery runs as SHARD_COUNT matrix shards of the `db` job, each with its own Postgres container.
// `node infra/ci/changes.mjs --db-select` with env DB_SHARD=<n> prints only shard n's part of the selection.
//
// Placement, stable and unmeasured (no per-file timing is kept in the tree):
//   - a pinned file goes where PINS says (the auth row checks both of its files in one report, so they share a shard);
//   - a SERIAL file alternates by its place in the SERIAL list, so each shard carries about a third of the serial group
//     (the web-server files, which build and drive Chromium, are the slow part of it);
//   - any other file goes by the first four bytes of the sha1 of its path, so adding a file never moves another.
// A file is in exactly one shard by construction; tests/ci/db-shards.test.ts proves the partition against the disk.
import { createHash } from 'node:crypto';

export const SHARD_COUNT = 3;
export const PINS = {
  'tests/db/auth-route-policy.test.ts': 1,
  'tests/db/auth-routing-pool.test.ts': 1,
};

export function shardOf(file, serial) {
  if (Object.hasOwn(PINS, file)) return PINS[file];
  const i = serial.indexOf(file);
  if (i >= 0) return (i % SHARD_COUNT) + 1;
  return (createHash('sha1').update(file).digest().readUInt32BE(0) % SHARD_COUNT) + 1;
}

// files -> an array of SHARD_COUNT arrays (index n-1 is shard n), each sorted.
export function partition(files, serial) {
  const out = Array.from({ length: SHARD_COUNT }, () => []);
  for (const f of files) out[shardOf(f, serial) - 1].push(f);
  return out.map((a) => a.sort());
}

export async function loadSerial() {
  const { SERIAL } = await import('../../tests/db/vitest.config.ts');
  return SERIAL;
}
