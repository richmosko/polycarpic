// POLY-107e, seceng's drill fix review T1: `ledger_exists` on an unreadable catalog answers "present" (1), so a broken instance never reads as an empty one, and a drill
// never SKIPs DR9 because a catalog read failed. The failure is injected by a `docker` shim, and every case asserts the shim fired.
import { chmodSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Files, fixtures, plantObject, tsToMs } from './artifacts.ts';
import { type Laptop, laptop } from './laptop.ts';
import { APP_KEY, INSTANCE, KEY_ID, type Stack, attach, pgContainer, sh } from './stack.ts';
import { type Fake, attachFake } from './uploader.ts';

let s: Stack, fake: Fake, lap: Laptop;
let setupError: string | null = null;
let SET: Files = {}, WAL: Files = {};
let boxCred = '';
const tsOf = (n: string) => /-(\d{8}T\d{6}Z)\.age$/.exec(n)![1]!;

beforeAll(() => {
  try {
    s = attach(); fake = attachFake(); lap = laptop(s, fake);
    ({ A: SET, WAL } = fixtures());
    boxCred = join(lap.dir, 'box-credential');
    writeFileSync(boxCred, `${KEY_ID}\n${APP_KEY}\n`); chmodSync(boxCred, 0o600);
  } catch (e) { setupError = String((e as Error).message); }
});
afterAll(() => { if (lap) lap.cleanup(); if (fake) fake.reset(); });
beforeEach(() => { if (setupError) throw new Error(setupError); lap.resetLogs(); lap.setFdesetup(0); fake.reset(); });
afterEach(() => { const ids = lap.scratches(); if (ids.length) sh('docker', ['rm', '-f', '-v', ...ids]); });

/** `ledger_exists <container>` sourced, in database `db`; `failOn` makes the docker call whose arguments contain it fail (exit 2) */
function exists(db: string, errexit: boolean, failOn = '') {
  const shim = join(lap.dir, 'failshim-exists'); sh('mkdir', ['-p', shim]);
  const real = sh('bash', ['-c', 'command -v docker']).out.trim();
  const fired = join(shim, 'fired'); rmSync(fired, { force: true });
  writeFileSync(join(shim, 'docker'), `#!/bin/bash\nif [ -n "$FAIL_ON" ] && [[ "$*" == *"$FAIL_ON"* ]]; then echo fired >> '${fired}'; echo 'psql: simulated failure' >&2; exit 2; fi\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const script = `HERE='${lap.infra}'; . "$HERE/backup/restore-lib.sh"; ${errexit ? '' : 'set +e;'} LEDGER_DB=${db} ledger_exists ${pgContainer()}`;
  const r = sh('bash', ['-c', script], { env: { PATH: `${shim}:${process.env.PATH}`, FAIL_ON: failOn } });
  return { out: r.out.trim(), code: r.code, err: r.err, fired: existsSync(fired) };
}

describe('T1: ledger_exists on an unreadable catalog says "present"', () => {
  it('controls: the seeded database answers 1, a database with no ledger table answers 0 (the shim does not fire)', () => {
    const a = exists('polycarpic', true);
    const b = exists('postgres', true);
    expect({ a: a.out, aFired: a.fired, b: b.out, bFired: b.fired }).toEqual({ a: '1', aFired: false, b: '0', bFired: false });
  });
  for (const errexit of [true, false]) {
    it(`the catalog read fails (${errexit ? "with the drill's set -e" : 'sourced without set -e'}): the answer is 1, never 0, and the function returns cleanly`, () => {
      for (const db of ['polycarpic', 'postgres']) { // even a database that really has no ledger answers "present" when it cannot be read
        const r = exists(db, errexit, 'pg_class');
        expect(r.fired, 'the shim failed the catalog read').toBe(true);
        expect({ db, out: r.out, code: r.code }).toEqual({ db, out: '1', code: 0 });
      }
    });
  }

  it('a REAL drill, the ledger tables absent on both restored copies and the first catalog read failing: no SKIP DR9 (the unreadable instance goes to the ledger check, whose own reads FAIL)', () => {
    const up = tsToMs(tsOf(Object.keys(SET)[0]!)) + 60_000;
    for (const [n, b] of Object.entries(SET)) plantObject(fake, s.major, 'dump', n, b, up);
    for (const [n, b] of Object.entries(WAL)) plantObject(fake, s.major, 'wal', n, b, up);
    const DROP = 'DROP TABLE public.journal_line, public.journal_entry, public.entity_journal_counter, public.ledger_account CASCADE';
    const hook = (v: string) => `docker exec "$${v}" psql -U postgres -X -d polycarpic -c "${DROP}" > /dev/null`;
    let m = lap.mutantInfra('drill.sh', /^(\s*)if restore_dump; then SC_DUMP=\$SC; else SC_DUMP=''; fi\s*$/m, `$1if restore_dump; then SC_DUMP=$SC; else SC_DUMP=''; fi; [ -z "$SC_DUMP" ] || ${hook('SC_DUMP')}`);
    m = lap.mutantInfraFrom(m, 'drill.sh', /^(\s*)if restore_base; then SC_BASE=\$SC; else SC_BASE=''; fi\s*$/m, `$1if restore_base; then SC_BASE=$SC; else SC_BASE=''; fi; [ -z "$SC_BASE" ] || ${hook('SC_BASE')}`);
    const before = new Date(tsToMs(tsOf(Object.keys(SET)[0]!)) + 120_000).toISOString().replace(/\.\d+Z$/, 'Z');
    const r = lap.run('drill.sh', ['--identity', lap.identity, '--read-credential', lap.credential, '--bucket', 'poly-test-bucket', '--box-credential', boxCred, '--instance', INSTANCE, '--before', before],
      { infra: m, env: { POLY107_FAIL_ON: "c.relname in ('journal_entry'", POLY107_FAIL_NTH: '1' } });
    expect(existsSync(join(lap.dir, 'failn')), 'the docker shim saw the catalog read').toBe(true);
    const dr9 = r.out.split('\n').flatMap((l) => { const x = /^(PASS|FAIL|SKIP) DR9 (.*)$/.exec(l); return x ? [{ kind: x[1]!, text: x[2]! }] : []; });
    expect(dr9.map((l) => l.kind), r.out.slice(-1800)).toEqual(['FAIL', 'FAIL']);
    expect(r.out).not.toMatch(/^SKIP DR9 /m);
    expect(r.out.trim().split('\n').pop()).toMatch(/^DRILL FAILED: .*\bDR9\b/);
    expect(r.code).toBe(1);
  }, 600_000);
});
