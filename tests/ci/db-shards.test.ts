// POLY-214: the db battery runs as matrix shards of the `db` job (infra/ci/db-shards.mjs, `changes.mjs --db-select` with env
// DB_SHARD=<n>). A file must run in exactly one shard on a full run; this preflight fails when one is in none or in two.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ci, node, ROOT } from './helpers.ts';

const FILES = readdirSync(join(ROOT, 'tests/db')).filter((f) => f.endsWith('.test.ts')).map((f) => `tests/db/${f}`).sort();
const mod = async (): Promise<any> => import(pathToFileURL(ci('db-shards.mjs')).href);
const serial = async (): Promise<string[]> => ((await import(pathToFileURL(join(ROOT, 'tests/db/vitest.config.ts')).href)) as { SERIAL: string[] }).SERIAL;
const ENV = { DB_AUTH: 'true', DB_TENANCY: 'true', DB_MIGRATE: 'true', DB_OPS: 'true' };
const select = (env: Record<string, string>) => node('changes.mjs', { args: ['--db-select'], env });
const count = async (): Promise<number> => (await mod()).SHARD_COUNT;
const nums = async (): Promise<number[]> => Array.from({ length: await count() }, (_, i) => i + 1);
const lines =(s: string) => s.split('\n').filter(Boolean);

// every *.test.ts below a subfolder of `dir`, at any depth
const nested = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
  if (!e.isDirectory()) return [];
  const sub = `${dir}/${e.name}`;
  return [...readdirSync(join(ROOT, sub)).filter((f) => f.endsWith('.test.ts')).map((f) => `${sub}/${f}`), ...nested(sub)];
});

describe('db shards: a partition of tests/db', () => {
  it('no *.test.ts sits in a tests/db subfolder (helpers included)  [red if: one does; the vitest config globs tests/db/**, but the shard lists read the top folder only, so such a file would run in no shard]', () => {
    expect(nested('tests/db'),'a test file in a tests/db subfolder runs in no shard; move it to tests/db/ or extend the shard lists').toEqual([]);
  });
  it('every tests/db file is in exactly one shard, and the shard counts add up to the count on disk  [red for a file in none or in two]', async () => {
    const { partition } = await mod();
    const parts: string[][] = partition(FILES, await serial());
    expect(parts.length).toBe(await count());
    for (const f of FILES) expect(parts.filter((p) => p.includes(f)).length, f).toBe(1);
    expect(parts.reduce((n, p) => n + p.length, 0)).toBe(FILES.length);
    expect(parts.flat().sort()).toEqual(FILES);
  });
  it('a full run through the selector prints each file once across the shards  [red if: the CLI drops, repeats or widens a file]', async () => {
    const got = (await nums()).map((n) => { const r = select({ ...ENV, DB_SHARD: String(n) }); expect(r.code, r.stderr).toBe(0); return lines(r.stdout); });
    expect(got.flat().sort()).toEqual(FILES);
    expect(new Set(got.flat()).size).toBe(FILES.length);
  });
  it('an area selection splits the same way: the shards together are the area\'s files, none twice', async () => {
    const env = { DB_AUTH: 'false', DB_TENANCY: 'false', DB_MIGRATE: 'true', DB_OPS: 'true' };
    const whole = lines(select(env).stdout);
    const got = (await nums()).flatMap((n) => lines(select({ ...env, DB_SHARD: String(n) }).stdout));
    expect(got.sort()).toEqual([...whole].sort());
    expect(whole.length).toBeGreaterThan(0);
  });
  it('both shards are non-trivial, and the serial group is split across them (neither shard holds all of it or none)  [red if: the split collapses]', async () => {
    const { partition } = await mod();
    const ser = await serial();
    const parts: string[][] = partition(FILES, ser);
    for (const p of parts) expect(p.length).toBeGreaterThan(FILES.length / (2 * parts.length));
    for (const p of parts) { const n = p.filter((f) => ser.includes(f)).length; expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(ser.length); }
  });
  it('the auth row\'s files share the shard that runs the auth-row step (shard 1)  [red if: a pin moves or a row file is added unpinned]', async () => {
    const { shardOf } = await mod();
    const { ROWS } = await import(pathToFileURL(ci('auth-row.mjs')).href);
    const ser = await serial();
    for (const { file } of ROWS.db) expect(shardOf(file, ser), file).toBe(1);
  });
  it('placement is stable: a file\'s shard does not depend on the other files', async () => {
    const { shardOf, partition } = await mod();
    const ser = await serial();
    const f = 'tests/db/zz-new-file.test.ts';
    const alone: string[][] = partition([f], ser);
    expect(alone[shardOf(f, ser) - 1]).toEqual([f]);
    const withAll: string[][] = partition([...FILES, f], ser);
    expect(withAll[shardOf(f, ser) - 1]).toContain(f);
    for (const g of FILES) expect(withAll[shardOf(g, ser) - 1], g).toContain(g);
  });
  it('a shard number outside 1..SHARD_COUNT is refused, and no DB_SHARD still prints `all` for a full run (local commands unchanged)', async () => {
    for (const bad of ['0', String((await count()) + 1), 'x', '']) expect(select({ ...ENV, DB_SHARD: bad }).code, JSON.stringify(bad)).toBe(1);
    const r = select(ENV);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe('all');
  });
});
