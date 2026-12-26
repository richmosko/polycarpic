// POLY-255: the memory budget of the one box. Every container's cap, long-running and one-shot, prod, staging and edge together, must fit the box
// beside what the host itself uses, with room to spare. The figures for the box and the host are measured (process/cairn/reviews/POLY-255/box-read.md);
// the caps are read from the shipped compose files, so a raised cap or a new service that does not fit is red here before it reaches the box.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..', '..');

/** MemTotal of the box (`free -m`), MiB. An "8 GB" plan gives this much, not 8,192. */
export const BOX_MIB = 7751;
/** What the kernel, Docker and the host's own services hold: 720 MiB measured, rounded up. */
export const HOST_MIB = 768;
/** The least that must stay free with every container at its cap at once. */
export const SPARE_MIB = 256;

const UNIT: Record<string, number> = { m: 1, g: 1024 };
export function mib(v: unknown): number {
  const m = /^(\d+)([mg])$/.exec(String(v));
  if (!m) throw new Error(`mem_limit ${JSON.stringify(v)} is not a whole number of m or g`);
  return Number(m[1]) * UNIT[m[2]!]!;
}

export function caps(file: string): Record<string, number> {
  const y = parse(readFileSync(join(ROOT, 'infra', 'compose', `${file}.yml`), 'utf8')) as { services: Record<string, { mem_limit?: unknown }> };
  const out: Record<string, number> = {};
  for (const [name, s] of Object.entries(y.services)) {
    if (s.mem_limit === undefined) throw new Error(`${file}.yml ${name}: no mem_limit, so the budget cannot count it`);
    out[`${file}.${name}`] = mib(s.mem_limit);
  }
  return out;
}

export function total(all: Record<string, number>): number {
  return Object.values(all).reduce((a, b) => a + b, 0);
}

describe('POLY-255: the box memory budget', () => {
  const all = { ...caps('prod'), ...caps('staging'), ...caps('edge') };

  it('every cap together, plus the host, leaves the stated spare  [red if: a cap is raised or a service added past the budget]', () => {
    const sum = total(all);
    expect(sum + HOST_MIB + SPARE_MIB, `caps ${sum} MiB + host ${HOST_MIB} + spare ${SPARE_MIB} against the box's ${BOX_MIB}: ${JSON.stringify(all)}`).toBeLessThanOrEqual(BOX_MIB);
  });

  it('counts every service of the three files  [red if: a service is renamed or added without the budget seeing it]', () => {
    expect(Object.keys(all).sort()).toEqual([
      'edge.caddy',
      'prod.auth', 'prod.backup', 'prod.migrate', 'prod.operator', 'prod.parser', 'prod.postgres', 'prod.uploader', 'prod.web', 'prod.worker',
      'staging.auth', 'staging.migrate', 'staging.operator', 'staging.parser', 'staging.postgres', 'staging.web', 'staging.worker',
    ]);
  });

  it('postgres keeps its shared buffers at or under a quarter of its cap  [red if: the cap is cut and the setting is left behind]', () => {
    for (const env of ['prod', 'staging'] as const) {
      const conf = readFileSync(join(ROOT, 'infra', 'postgres', `postgresql.${env}.conf`), 'utf8');
      const m = /^shared_buffers = (\d+)MB$/m.exec(conf);
      expect(m, `${env}: shared_buffers in MB`).not.toBeNull();
      expect(Number(m![1]) * 4, `${env}: shared_buffers ${m![1]} MB against a cap of ${all[`${env}.postgres`]} MiB`).toBeLessThanOrEqual(all[`${env}.postgres`]!);
    }
  });

  it('reads a cap written in m or g and refuses any other form  [red if: a cap in bytes or with a fraction is silently miscounted]', () => {
    expect(mib('160m')).toBe(160);
    expect(mib('3g')).toBe(3072);
    for (const bad of ['1.5g', '268435456', '256M', '', undefined]) expect(() => mib(bad)).toThrow();
  });
});
