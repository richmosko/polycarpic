// POLY-107e, seceng's drill review D1 and D2 (security-review.md "Drill review (8be6325d)"; security-conditions R15 "Result texts, exact" 6b).
// D1: a psql or docker error inside the ledger check must never stop the drill and never read as a pass, a zero or an empty set. The failure is injected
//     by a `docker` shim that makes ONE call fail like a psql error (exit 2) when its arguments contain a chosen text.
// D2: numbers 1, 3, 3 (a duplicate hiding a gap) must FAIL L3's gap part when the unique key is gone.
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Files, fixtures, plantObject, tsToMs } from './artifacts.ts';
import { type Laptop, laptop } from './laptop.ts';
import { chainFault } from './ledger-seed.ts';
import { APP_KEY, INSTANCE, KEY_ID, type Stack, attach, pgContainer, sh } from './stack.ts';
import { type Fake, attachFake } from './uploader.ts';

let s: Stack, fake: Fake, lap: Laptop;
let setupError: string | null = null;
let SET: Files = {}, WAL: Files = {};
let boxCred = '';
let NEWEST = '', TB = '';
const DBS: string[] = [];
const pg = (db: string, sql: string) => s.superSql(sql, db);
const tsOf = (n: string) => /-(\d{8}T\d{6}Z)\.age$/.exec(n)![1]!;

beforeAll(() => {
  try {
    s = attach(); fake = attachFake(); lap = laptop(s, fake);
    ({ A: SET, WAL } = fixtures());
    boxCred = join(lap.dir, 'box-credential');
    writeFileSync(boxCred, `${KEY_ID}\n${APP_KEY}\n`); chmodSync(boxCred, 0o600);
    pg('postgres', 'CREATE DATABASE lr_base'); DBS.push('lr_base');
    const r = sh('bash', ['-c', `docker exec ${pgContainer()} pg_dump -U postgres polycarpic | docker exec -i ${pgContainer()} psql -U postgres -X -q -v ON_ERROR_STOP=1 -d lr_base`]);
    if (r.code !== 0) throw new Error(`copy of the seeded source: ${r.err.slice(-300)}`);
    NEWEST = pg('lr_base', `select to_char(max(created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.journal_entry`);
    TB = pg('lr_base', `select to_char((max(created_at) + interval '1 minute') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.journal_entry`);
  } catch (e) { setupError = String((e as Error).message); }
});
afterAll(() => {
  if (s) for (const db of DBS.reverse()) { try { pg('postgres', `DROP DATABASE IF EXISTS ${db}`); } catch { /* torn down with the stack */ } }
  if (lap) lap.cleanup();
  if (fake) fake.reset();
});
beforeEach(() => { if (setupError) throw new Error(setupError); lap.resetLogs(); lap.setFdesetup(0); fake.reset(); });
afterEach(() => { const ids = lap.scratches(); if (ids.length) sh('docker', ['rm', '-f', '-v', ...ids]); });

/** the ledger check sourced, with one psql call made to fail: `failOn` is a text of that call's SQL; `errexit` keeps the lib's own `set -e` (the drill's) or turns it off (a harness that sources it) */
function checkWithFailure(inst: 'dump' | 'base', failOn: string, errexit: boolean, db = 'lr_base') {
  const shim = join(lap.dir, 'failshim'); sh('mkdir', ['-p', shim]);
  const real = sh('bash', ['-c', 'command -v docker']).out.trim();
  const fired = join(shim, 'fired'); rmSync(fired, { force: true });
  writeFileSync(join(shim, 'docker'), `#!/bin/bash\nif [[ "$*" == *"$FAIL_ON"* ]]; then echo fired >> '${fired}'; echo 'psql: simulated failure' >&2; exit 2; fi\nexec '${real}' "$@"\n`, { mode: 0o755 });
  // the failing text travels in the environment, never inside the script string: it holds quotes of its own
  const script = `HERE='${lap.infra}'; . "$HERE/backup/restore-lib.sh"; ${errexit ? '' : 'set +e;'} res() { printf '%s %s %s\\n' "$1" "$2" "$3"; }; LEDGER_DB=${db} ledger_check ${inst} ${pgContainer()} '${TB}'`;
  const r = sh('bash', ['-c', script], { env: { PATH: `${shim}:${process.env.PATH}`, FAIL_ON: failOn } });
  const m = /^(PASS|FAIL|SKIP) DR9 (.*)$/m.exec(r.out);
  return { kind: m?.[1], text: m?.[2] ?? '', out: r.out, err: r.err, code: r.code, fired: existsSync(fired) };
}

describe('D1: a read that fails is a FAIL part, never a pass and never an abort (R15 6b, exact texts)', () => {
  // the SQL text that picks each sub-check's query out of the lib
  const READS: Array<{ id: string; failOn: string; text: (inst: string) => string }> = [
    // POLY-190 C4: each call is picked by its tag, never by its query text
    { id: 'L1', failOn: '/* L1 */', text: (i) => `${i}: L1 could not be read; newest entry ${NEWEST}` },
    { id: 'L2', failOn: '/* L2 */', text: (i) => `${i}: L2 could not be read; newest entry ${NEWEST}` },
    { id: 'L3', failOn: '/* L3N */', text: (i) => `${i}: L3 could not be read; newest entry ${NEWEST}` },
    { id: 'L4', failOn: '/* L4T */', text: (i) => `${i}: L4 could not be read; newest entry ${NEWEST}` },
    { id: 'L0 newest', failOn: '/* L0N */', text: (i) => `${i}: L0 could not be read; newest entry unknown` }, // POLY-190: L5 removed, the newest entry is L0's information
    { id: 'L0 counts', failOn: '/* L0J */', text: (i) => `${i}: L0 could not be read; newest entry ${NEWEST}` },
    { id: 'L0 tables', failOn: '/* L0M */', text: (i) => `${i}: L0 could not be read; newest entry unknown` },
  ];
  for (const rd of READS) {
    for (const errexit of [true, false]) {
      it(`${rd.id} unreadable (${errexit ? "with the drill's set -e" : 'sourced without set -e'}): one DR9 FAIL line "${rd.id.startsWith('L0') ? 'L0' : rd.id} could not be read", on both instances, the lib returns`, () => {
        for (const inst of ['dump', 'base'] as const) {
          const r = checkWithFailure(inst, rd.failOn, errexit);
          expect(r.fired, `the shim never failed a call containing ${rd.failOn}: the case would test nothing`).toBe(true);
          expect({ inst, kind: r.kind, text: r.text, err: r.err.slice(-300) }).toMatchObject({ inst, kind: 'FAIL', text: rd.text(inst) });
          expect(r.out.split('\n').filter((l) => /^(PASS|FAIL|SKIP) DR9 /.test(l))).toHaveLength(1);
        }
      });
    }
  }

  it('a REAL drill whose dump-instance newest-entry read fails: the dump line FAILs `L0 could not be read`, the base line still PASSES, DR10 to DR12 print, the report is written, `DRILL FAILED: DR9`, exit 1 (not 2)', () => {
    const up = tsToMs(tsOf(Object.keys(SET)[0]!)) + 60_000;
    for (const [n, b] of Object.entries(SET)) plantObject(fake, s.major, 'dump', n, b, up);
    for (const [n, b] of Object.entries(WAL)) plantObject(fake, s.major, 'wal', n, b, up);
    const before = new Date(tsToMs(tsOf(Object.keys(SET)[0]!)) + 120_000).toISOString().replace(/\.\d+Z$/, 'Z');
    const report = join(lap.dir, 'unreadable-report.md');
    const r = lap.run('drill.sh', ['--identity', lap.identity, '--read-credential', lap.credential, '--bucket', 'poly-test-bucket', '--box-credential', boxCred, '--instance', INSTANCE, '--before', before, '--report', report],
      { env: { POLY107_FAIL_ON: '/* L0N */', POLY107_FAIL_NTH: '1' } }); // POLY-190 C4: picked by its tag
    expect(existsSync(join(lap.dir, 'failn')), 'the docker shim saw a call containing the failing text').toBe(true);
    const dr9 = r.out.split('\n').flatMap((l) => { const m = /^(PASS|FAIL|SKIP) DR9 (.*)$/.exec(l); return m ? [{ kind: m[1]!, text: m[2]! }] : []; });
    expect(dr9.map((l) => l.kind), r.out.slice(-1800) + r.err.slice(-500)).toEqual(['FAIL', 'PASS']);
    expect(dr9[0]!.text).toBe('dump: L0 could not be read; newest entry unknown');
    for (const id of ['DR10', 'DR11', 'DR12']) expect(r.out, id).toMatch(new RegExp(`^(PASS|FAIL|SKIP) ${id}\\b`, 'm'));
    expect({ code: r.code, last: r.out.trim().split('\n').pop() }).toEqual({ code: 1, last: 'DRILL FAILED: DR9' });
    expect(existsSync(report)).toBe(true);
    expect(readFileSync(report, 'utf8')).toContain('DR9');
  }, 600_000);
});

// POLY-109: L4 reads every listed trigger in ONE query and judges the answer line by line, so an answer that ran (exit 0) but is not exactly one
// known mode a listed trigger must never count as armed.
describe('L4: an answer that is not one known mode a listed trigger is unreadable, never a pass', () => {
  /** the ledger check with L4's own answer passed through `filter`; `infra` is a mutant copy of the lib */
  function checkWithAnswer(filter: string, infra = lap.infra) {
    const shim = join(lap.dir, 'answershim'); sh('mkdir', ['-p', shim]);
    const real = sh('bash', ['-c', 'command -v docker']).out.trim();
    const fired = join(shim, 'fired'); rmSync(fired, { force: true });
    writeFileSync(join(shim, 'docker'), `#!/bin/bash\nif [[ "$*" == *'/* L4T */'* ]]; then echo fired >> '${fired}'; '${real}' "$@" | ${filter}; exit 0; fi\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const script = `HERE='${infra}'; . "$HERE/backup/restore-lib.sh"; res() { printf '%s %s %s\\n' "$1" "$2" "$3"; }; LEDGER_DB=lr_base ledger_check dump ${pgContainer()} '${TB}'`;
    const r = sh('bash', ['-c', script], { env: { PATH: `${shim}:${process.env.PATH}` } });
    const m = /^(PASS|FAIL|SKIP) DR9 (.*)$/m.exec(r.out);
    expect(existsSync(fired), 'the shim never saw L4\'s query: the case would test nothing').toBe(true);
    return { kind: m?.[1], text: m?.[2] ?? '', err: r.err.slice(-300) };
  }
  const UNREAD = () => ({ kind: 'FAIL', text: `dump: L4 could not be read; newest entry ${NEWEST}` });
  const BAD: Array<[string, string]> = [
    ['a line short', `sed '$d'`],
    ['a line over', `sed '$p'`],
    ['a mode no trigger can have', `sed '1s/|A$/|Z/'`],
    ['an empty answer', `sed d`],
  ];
  it('control: the answer passed through untouched is a PASS', () => {
    expect(checkWithAnswer('cat')).toMatchObject({ kind: 'PASS' });
  });
  for (const [label, filter] of BAD) {
    it(`${label}: \`L4 could not be read\``, () => {
      expect(checkWithAnswer(filter)).toMatchObject(UNREAD());
    });
  }
  it('each of the two refusals in the lib is what stops these: without it the same answers PASS', () => {
    const noOver = lap.mutantInfra('backup/restore-lib.sh', 'if IFS= read -r row; then unread 4; fi', ':');
    expect(checkWithAnswer(`sed '$p'`, noOver)).toMatchObject({ kind: 'PASS' });
    const noMode = lap.mutantInfra('backup/restore-lib.sh', '*) unread 4 ;;', '*) k=$((k + 1)) ;;');
    for (const [, filter] of BAD.filter(([l]) => l !== 'a line over')) expect(checkWithAnswer(filter, noMode), filter).toMatchObject({ kind: 'PASS' });
  });
});

describe('D2: a duplicate number hiding a gap (1, 3, 3), the unique key gone in the scratch copy', () => {
  it('FAILs L3 on the gap part, which does not lean on the unique key: `L3 numbers are not 1..n without a gap in 1 entities`', () => {
    pg('postgres', 'CREATE DATABASE lr_dup TEMPLATE lr_base'); DBS.push('lr_dup');
    // seed-B has numbers 1, 2: make them 1, 3, 3 (count 2... three entries are needed: add one by copying line-free? no, keep two entries: 1, 3 would be a plain gap).
    // seed-A has five: 1..5 becomes 1, 3, 3, 4, 5 (n = 5, max = 5, min = 1): min and max alone see nothing wrong.
    const key = pg('lr_dup', `select conname from pg_constraint where conrelid = 'public.journal_entry'::regclass and contype = 'u' and pg_get_constraintdef(oid) like '%journal_number%'`);
    expect(key, 'the unique key on (entity_id, journal_number)').not.toBe('');
    pg('lr_dup', `ALTER TABLE public.journal_entry DROP CONSTRAINT ${key}`);
    pg('lr_dup', chainFault(`UPDATE public.journal_entry SET journal_number = 3 WHERE entity_id = (select id from public.entity where name = 'seed-A') AND journal_number = 2`, ['journal_entry']));
    const script = `HERE='${lap.infra}'; . "$HERE/backup/restore-lib.sh"; set +e; res() { printf '%s %s %s\\n' "$1" "$2" "$3"; }; LEDGER_DB=lr_dup ledger_check dump ${pgContainer()} '${TB}'`;
    const r = sh('bash', ['-c', script]);
    const line = /^(PASS|FAIL) DR9 (.*)$/m.exec(r.out);
    expect({ kind: line?.[1], text: line?.[2] }).toEqual({ kind: 'FAIL', text: `dump: L3 numbers are not 1..n without a gap in 1 entities; newest entry ${NEWEST}` });
  });
});
