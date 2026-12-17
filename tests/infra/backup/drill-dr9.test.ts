// POLY-229: the DR9 and DR12 cases on real restores, split out of drill.test.ts so the drill files spread over the CI shards (same stack, same head).
// POLY-99 R8 (infra/drill.sh): the §6.7 assertions DR1-DR11, the last line and exit code per outcome, --report. SUITE DESIGN (ruling Guards @ 2bf5a6ba): two real
// drill runs only (each restores --base and --dump into two scratch containers): one happy, and one carrying EVERY planted fault at once, whose single output
// asserts each FAIL id. The set is the globalSetup's real one (backup.sh, archive-wal.sh), planted into fake-b2 per run.
//
// Pins 34-35 (test-plan.md): output lines are `PASS|FAIL|SKIP <id> <text>`; the last line `DRILL PASSED` (0), `DRILL PASSED WITH SKIPS: <ids>` (3) or
// `DRILL FAILED: <ids>` (1); usage 2. The stack carries a seeded ledger (ledger-seed.ts, POLY-107e): DR9 is PASS on both restored instances and DR12 (the hash
// chain, POLY-109) is PASS on both, so the happy run is exit 0 `DRILL PASSED`. DR8 counts the one planted session. DR10 (architect, POLY-99.md @ e585d393) runs on a probe object `<instance>/drill/probe-<UTC TS>` the drill uploads with the box
// key, never on a backup object: DELETE, `PUT ?retention` and `PUT ?object-lock` must be refused; a plain PUT over the probe's name passes only if the ORIGINAL
// version (by fileId) still downloads with its original sha256. The drill must continue past a failed check so one run reports every FAIL id.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Files, fixtures, msToTs, plantObject, plantVersion, tsToMs } from './artifacts.ts';
import { type Laptop, laptop } from './laptop.ts';
import { MIGRATIONS, TRIGGER_COUNT, UNTAGGED_COUNT } from './ledger-triggers.ts';
import { APP_KEY, INSTANCE, KEY_ID, PROJECT, type Stack, attach, sh } from './stack.ts';
import { type Fake, attachFake } from './uploader.ts';

let s: Stack, fake: Fake, lap: Laptop;
let setupError: string | null = null;
let SET: Files = {}, WAL: Files = {}, B: Files = {}, FSET: Files = {}, FWAL: Files = {};
let boxCred = '';

beforeAll(() => {
  try {
    s = attach(); fake = attachFake(); lap = laptop(s, fake);
    ({ A: SET, WAL, B, F: FSET, WALF: FWAL } = fixtures());
    boxCred = join(lap.dir, 'box-credential');
    writeFileSync(boxCred, `${KEY_ID}\n${APP_KEY}\n`); chmodSync(boxCred, 0o600);
  } catch (e) { setupError = String((e as Error).message); }
});
afterAll(() => { if (lap) lap.cleanup(); if (fake) fake.reset(); });
beforeEach(() => { if (setupError) throw new Error(setupError); lap.resetLogs(); lap.setFdesetup(0); fake.reset(); });

afterEach(() => { const ids = lap.scratches(); if (ids.length) sh('docker', ['rm', '-f', '-v', ...ids]); }); // a failed case must not leave a labelled scratch for the next file's WARN check
const tsOf = (n: string) => /-(\d{8}T\d{6}Z)\.age$/.exec(n)![1]!;
const TS0 = () => tsOf(Object.keys(SET)[0]!);
/** plant the set (as the uploader leaves it) and the WAL; `rename` maps each set name, `replace` swaps the bytes of one kind, `siblingWrong` names kinds whose sibling lies */
function plant(o: { rename?: (n: string) => string; replace?: Record<string, Buffer>; siblingWrong?: string[]; uploadedMs?: number; set?: Files; wal?: Files } = {}) {
  const set = o.set ?? SET, wal = o.wal ?? WAL;
  const up = o.uploadedMs ?? tsToMs(tsOf(Object.keys(set)[0]!)) + 60_000;
  const rn = o.rename ?? ((n: string) => n);
  for (const [n, b] of Object.entries(set)) {
    const kind = n.split('-')[0]!;
    plantObject(fake, s.major, 'dump', rn(n), o.replace?.[kind] ?? b, up, { sibling: o.siblingWrong?.includes(kind) ? 'wrong' : true });
  }
  for (const [n, b] of Object.entries(wal)) plantObject(fake, s.major, 'wal', n, b, up);
}
const DRILL = (extra: string[] = []) => ['--identity', lap.identity, '--read-credential', lap.credential, '--bucket', 'poly-test-bucket', '--box-credential', boxCred, '--instance', INSTANCE, ...extra];
/** `--before` two minutes after a set's <TS>: DR4's T (POLY-190). The WAL's last heartbeat commit follows that set's backup within seconds, so R is inside DR4's window whatever the suite's wall clock. */
const beforeOf = (set: Files) => ['--before', new Date(tsToMs(tsOf(Object.keys(set)[0]!)) + 120_000).toISOString().replace(/\.\d+Z$/, 'Z')];
/** every result line of one id, in order (DR9 has one per instance) */
const lines = (out: string, id: string) => out.split('\n').flatMap((l) => { const m = new RegExp(`^(PASS|FAIL|SKIP) ${id} ?(.*)$`).exec(l); return m ? [{ kind: m[1]!, text: m[2]! }] : []; });
const checks = (out: string) => Object.fromEntries(out.split('\n').flatMap((l) => { const m = /^(PASS|FAIL|SKIP) (DR\d+) ?(.*)$/.exec(l); return m ? [[m[2]!, { kind: m[1]!, text: m[3]! }]] : []; }));
const last = (out: string) => out.trim().split('\n').pop() ?? '';

describe('DR9 and DR12 on real restores (R15, R15a, F8): each case is one real run on the seeded stack', () => {
  const DROP = 'DROP TABLE public.journal_chain, public.journal_line, public.journal_entry, public.entity_journal_counter, public.ledger_account CASCADE';
  const inDump = (q: string) => `docker exec "$SC_DUMP" psql -U postgres -X -d polycarpic -c "${q}" > /dev/null`;
  const inBase = (q: string) => `docker exec "$SC_BASE" psql -U postgres -X -d polycarpic -c "${q}" > /dev/null`;
  const DUMP_LINE = /^(\s*)if restore_dump; then SC_DUMP=\$SC; else SC_DUMP=''; fi\s*$/m;
  const BASE_LINE = /^(\s*)if restore_base; then SC_BASE=\$SC; else SC_BASE=''; fi\s*$/m;
  const inst = (dr9: Array<{ kind: string; text: string }>, which: string) => dr9.find((l) => new RegExp(`^"?${which}: `).test(l.text));

  it('SOURCE-SIDE FAULT: journal_entry_90_append_only disabled in the source before the backup, and a broken chain in both entities: DR9 FAIL on BOTH instances naming it with mode D and no other sub-check; DR12 FAIL on BOTH with counts and codes only; `DRILL FAILED: DR9 DR12`, exit 1', () => {
    plant({ set: FSET, wal: FWAL });
    const r = lap.run('drill.sh', DRILL(beforeOf(FSET)));
    const c = checks(r.out);
    const dr9 = lines(r.out, 'DR9');
    expect(dr9.map((l) => l.kind), r.out.slice(-1800)).toEqual(['FAIL', 'FAIL']);
    for (const which of ['dump', 'base']) {
      const l = inst(dr9, which);
      expect(l?.text, JSON.stringify(dr9)).toMatch(/\bL4\b/);
      expect(l?.text).toMatch(/journal_entry_90_append_only[^,;]*\bD\b/); // the mode found: the non-default mode travelled through the dump's post-data and the base backup
      expect(l?.text).not.toMatch(/\bL[0-3]\b/); // nothing else is wrong with the ledger (POLY-190: no L5 any more)
      expect(l?.text).not.toMatch(/journal_entry_(05|91|10|20|30)_/); // and no other trigger is named
    }
    expect(c.DR4?.kind, `DR4: ${JSON.stringify(c.DR4)}`).toBe('PASS'); // the run selected the faulted set and recovered its base through its WAL
    // addendum 2: the whole line, codes in byte order, ASCII only (the drill's filter would turn anything else into `?`)
    expect(lines(r.out, 'DR12').map((l) => `${l.kind} ${l.text}`).sort()).toEqual(['base', 'dump'].map((i) => `FAIL ${i}: 2 of 2 entities break (hash_mismatch x1, head_mismatch x1)`));
    for (const l of r.out.split('\n').filter((x) => x.includes(' DR12 '))) expect(l).toMatch(/^[\x20-\x7e]+$/);
    expect(r.out).not.toContain('seed'); // no description, no entity name
    expect({ code: r.code, last: last(r.out) }).toEqual({ code: 1, last: expect.stringMatching(/^DRILL FAILED: (?=.*\bDR9\b)(?=.*\bDR12\b)/) });
  }, 600_000);

  const chain = (sql: string) => ['05_refuse', '90_append_only'].map((g) => `ALTER TABLE public.journal_chain DISABLE TRIGGER journal_chain_${g}`).concat(sql,
    ['05_refuse', '90_append_only'].map((g) => `ALTER TABLE public.journal_chain ENABLE ALWAYS TRIGGER journal_chain_${g}`)).join('; ');
  const tampered = (o: { dump?: string; base?: string }) => {
    let m = '';
    const put = (line: RegExp, to: string) => { m = m ? lap.mutantInfraFrom(m, 'drill.sh', line, to) : lap.mutantInfra('drill.sh', line, to); };
    if (o.dump) put(DUMP_LINE, `$1if restore_dump; then SC_DUMP=$SC; else SC_DUMP=''; fi; [ -z "$SC_DUMP" ] || ${inDump(o.dump)}`);
    if (o.base) put(BASE_LINE, `$1if restore_base; then SC_BASE=$SC; else SC_BASE=''; fi; [ -z "$SC_BASE" ] || ${inBase(o.base)}`);
    return m;
  };
  const dr12 = (out: string) => lines(out, 'DR12').map((l) => `${l.kind} ${l.text}`).sort();
  const B_ID = `(SELECT id FROM public.entity WHERE name = 'seed-B')`;
  const PASSES = (i: string) => `PASS ${i}: 2 entities, 7 entries chained and verified (verify.sql)`;

  it('DR12 judges each instance on its own rows: a chain row deleted in the restored dump only -> FAIL on dump (entry_unchained), PASS on base, both DR9 PASS; DR7 fails too, since the two copies now hold different row counts; `DRILL FAILED: DR12, DR7`, exit 1', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tampered({ dump: chain(`DELETE FROM public.journal_chain WHERE journal_number = 2 AND entity_id = ${B_ID}`) }) });
    expect(lines(r.out, 'DR9').map((l) => l.kind), r.out.slice(-1800)).toEqual(['PASS', 'PASS']);
    expect(dr12(r.out)).toEqual(['FAIL dump: 1 of 2 entities break (entry_unchained x1)', PASSES('base')]);
    expect({ code: r.code, last: last(r.out) }).toEqual({ code: 1, last: 'DRILL FAILED: DR12, DR7' });
  }, 600_000);

  // H33: the verifier is the checkout's file run as postgres, never the function inside the copy under test.
  it('a restored app.verify_chain that always says ok changes nothing: DR12 still reports the break', () => {
    plant();
    const liar = `CREATE OR REPLACE FUNCTION app.verify_chain(p_entity uuid) RETURNS TABLE (verdict text, journal_number bigint, entries bigint) LANGUAGE sql AS 'select text(''ok''), null::bigint, 0::bigint'`;
    const bad = `${chain(`UPDATE public.journal_chain SET entry_hash = sha256('x') WHERE journal_number = 1 AND entity_id = ${B_ID}`)}; DROP FUNCTION app.verify_chain(uuid); ${liar}`;
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tampered({ base: bad }) });
    expect(dr12(r.out), r.out.slice(-1800)).toEqual(['FAIL base: 1 of 2 entities break (hash_mismatch x1)', PASSES('dump')]);
  }, 600_000);

  it('a copy the verifier cannot read -> FAIL `the chain could not be read`, never a PASS with nothing checked', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tampered({ dump: 'ALTER TABLE public.journal_chain RENAME COLUMN entry_hash TO gone' }) });
    expect(dr12(r.out), r.out.slice(-1800)).toEqual(['FAIL dump: the chain could not be read', PASSES('base')]);
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR12\b/);
  }, 600_000);

  it('the verifier file missing from the checkout -> FAIL `(verifier file missing)` on each instance and no shell error (R9)', () => {
    plant();
    const file = join(lap.dir, 'packages', 'ledger', 'chain', 'verify.sql'); // POLY-223: the file a post-0058 copy is judged by
    renameSync(file, `${file}.away`);
    try {
      const r = lap.run('drill.sh', DRILL(beforeOf(SET)));
      expect(dr12(r.out), r.out.slice(-1800)).toEqual(['base', 'dump'].map((i) => `FAIL ${i}: the chain could not be read (verifier file missing)`));
      expect(r.err).not.toMatch(/No such file|unbound variable|syntax error/);
      expect({ code: r.code, last: last(r.out) }).toEqual({ code: 1, last: 'DRILL FAILED: DR12' });
    } finally { renameSync(`${file}.away`, file); }
  }, 600_000);

  it('F8 for DR12: a DR12 block that always prints SKIP, on a run where journal_chain exists, ends `DRILL FAILED: DR12` (exit 1): the SKIP is exempt only while no public.journal_chain exists', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: lap.mutantInfra('drill.sh', /if \[ "\$chain" = f \]; then/, 'if true; then') });
    expect(r.out).toMatch(/^SKIP DR12 /m); // the mutant did what it says
    expect(checks(r.out).DR12).toMatchObject({ kind: 'FAIL', text: expect.stringContaining('skipped without a failure') });
    expect({ code: r.code, last: last(r.out) }).toEqual({ code: 1, last: expect.stringMatching(/^DRILL FAILED: .*\bDR12\b/) });
  }, 600_000);

  it('the dump instance not restored (pg_restore fails): FAIL DR8 beside `FAIL DR9 "dump: no restored instance to check"`; the base line still runs and PASSES', () => {
    plant();
    const m = lap.mutantInfra('backup/restore-lib.sh', /pg_restore -U postgres --create -d postgres/, 'false');
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: m });
    const dr9 = lines(r.out, 'DR9');
    expect(dr9, r.out.slice(-1500)).toHaveLength(2);
    expect(inst(dr9, 'dump')).toMatchObject({ kind: 'FAIL', text: expect.stringContaining('dump: no restored instance to check') });
    expect(inst(dr9, 'base')?.kind).toBe('PASS');
    expect(checks(r.out).DR8?.kind).toBe('FAIL');
    expect(r.code).toBe(1);
    expect(last(r.out)).toMatch(/^DRILL FAILED: (?=.*\bDR8\b)(?=.*\bDR9\b)/);
  }, 600_000);

  it('F8: a DR9 block that always prints SKIP, on a run where the ledger exists, ends `DRILL FAILED: DR9` (exit 1), the SKIP itself turned into a FAIL', () => {
    plant();
    const m = lap.mutantInfra('drill.sh', /elif \[ "\$hasl_dump" = 0 \] && \[ "\$hasl_base" = 0 \]; then/, 'elif true; then');
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: m });
    const dr9 = lines(r.out, 'DR9');
    expect(r.out).toMatch(/^SKIP DR9 /m); // the mutant did what it says
    expect(dr9.some((l) => l.kind === 'FAIL' && /skipped without a failure/.test(l.text)), JSON.stringify(dr9)).toBe(true);
    expect(Object.entries(checks(r.out)).filter(([id, v]) => id !== 'DR9' && v.kind === 'FAIL')).toEqual([]);
    expect({ code: r.code, last: last(r.out) }).toEqual({ code: 1, last: expect.stringMatching(/^DRILL FAILED: .*\bDR9\b/) });
  }, 600_000);

  it('F8, the SKIP that is allowed: the four ledger tables absent on BOTH restored instances (a --before older than the migration) -> SKIP DR9 on each line, accepted; the run ends `not checked` with DR9 and DR12, exit 3, no FAIL', () => {
    plant();
    let m = lap.mutantInfra('drill.sh', DUMP_LINE, `$1if restore_dump; then SC_DUMP=$SC; else SC_DUMP=''; fi; [ -z "$SC_DUMP" ] || ${inDump(DROP)}`);
    m = lap.mutantInfraFrom(m, 'drill.sh', BASE_LINE, `$1if restore_base; then SC_BASE=$SC; else SC_BASE=''; fi; [ -z "$SC_BASE" ] || ${inBase(DROP)}`);
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: m });
    const dr9 = lines(r.out, 'DR9');
    expect(dr9.map((l) => l.kind), r.out.slice(-1800)).toEqual(['SKIP', 'SKIP']);
    expect(Object.entries(checks(r.out)).filter(([, v]) => v.kind === 'FAIL'), r.out.slice(-1800)).toEqual([]);
    expect({ code: r.code, last: last(r.out) }).toEqual({ code: 3, last: expect.stringMatching(/^DRILL INCOMPLETE: not checked: (?=.*\bDR9\b)(?=.*\bDR12\b)/) });
  }, 600_000);

  it('the instances must agree: ledger tables absent on the dump instance only -> that line FAILs L0 (`the restored database has no ..., so there is nothing to check`), the base line still checks', () => {
    plant();
    const m = lap.mutantInfra('drill.sh', DUMP_LINE, `$1if restore_dump; then SC_DUMP=$SC; else SC_DUMP=''; fi; [ -z "$SC_DUMP" ] || ${inDump(DROP)}`);
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: m });
    const dr9 = lines(r.out, 'DR9');
    expect(inst(dr9, 'dump'), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL', text: expect.stringMatching(/the restored database has no .*, so there is nothing to check/) });
    expect(inst(dr9, 'base')?.kind).toBe('PASS');
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR9\b/);
  }, 600_000);
});
