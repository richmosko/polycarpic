// POLY-147 ruling R6: identity in a psql script is a bound call (\bind, psql >= 16). The harness checks the psql it will actually use:
// the server container's, or the host's when POLY_TEST_PG_URL skips Docker (a developer's host psql can be older: 14 on one Mac).
// POLY-187 row 2: its own module, so tests/ci/db-psql-version.test.ts can run it against a stand-in psql with no database.
import { spawnSync } from 'node:child_process';

export const PSQL_MIN_MAJOR = 16;

/** The major version in `psql --version` output (`psql (PostgreSQL) 17.2`, `14.10 (Homebrew)`), or 0 when there is none. */
export function psqlMajor(out: string): number {
  // The number after `(PostgreSQL)` first: the older end-of-line parse read `16beta1` as 1.
  return Number(/\(PostgreSQL\)\s+(\d+)/.exec(out)?.[1] ?? /(\d+)(?:\.\d+)*\s*(?:\(|$)/m.exec(out.trim())?.[1] ?? /(\d+)/.exec(out)?.[1] ?? 0);
}

/** Throws unless the psql the harness will run (in `container`, else `psql` on PATH, or `bin`) is at least 16. */
export function requirePsql16(container: string | null, bin = 'psql'): void {
  const r = container ? spawnSync('docker', ['exec', container, 'psql', '--version'], { encoding: 'utf8' }) : spawnSync(bin, ['--version'], { encoding: 'utf8' });
  const out = r.stdout ?? '', err = (r.stderr ?? '') + (r.error ? String(r.error) : '');
  if (r.status !== 0 || psqlMajor(out) < PSQL_MIN_MAJOR) throw new Error(`psql >= ${PSQL_MIN_MAJOR} is required for \\bind (found: ${out.trim() || err.trim() || 'none'})`);
}
