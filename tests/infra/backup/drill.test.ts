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
let lastFault: { fresh: string; dumpName: string } | null = null;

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
/** `--before` two minutes after a set's <TS>: R15a's T. The seed's last entry is posted just before that set's backup, so it is inside the 20-minute window whatever the suite's wall clock. */
const beforeOf = (set: Files) => ['--before', new Date(tsToMs(tsOf(Object.keys(set)[0]!)) + 120_000).toISOString().replace(/\.\d+Z$/, 'Z')];
/** every result line of one id, in order (DR9 has one per instance) */
const lines = (out: string, id: string) => out.split('\n').flatMap((l) => { const m = new RegExp(`^(PASS|FAIL|SKIP) ${id} ?(.*)$`).exec(l); return m ? [{ kind: m[1]!, text: m[2]! }] : []; });
const checks = (out: string) => Object.fromEntries(out.split('\n').flatMap((l) => { const m = /^(PASS|FAIL|SKIP) (DR\d+) ?(.*)$/.exec(l); return m ? [[m[2]!, { kind: m[1]!, text: m[3]! }]] : []; }));
const last = (out: string) => out.trim().split('\n').pop() ?? '';

describe('drill.sh usage and hygiene (R8)', () => {
  it('no arguments or a missing required option -> exit 2 with a `usage: drill.sh` line; a 0644 identity -> exit 2; nothing is decrypted or started', () => {
    for (const args of [[], DRILL().filter((a) => a !== '--box-credential' && a !== boxCred), ['--identity', lap.identity]]) {
      const r = lap.run('drill.sh', args);
      expect({ code: r.code, last: last(r.err).startsWith('usage: drill.sh') || last(r.out).startsWith('usage: drill.sh') }).toEqual({ code: 2, last: true });
    }
    const m = lap.run('drill.sh', DRILL(), { identityMode: 0o644 });
    expect(m.code).toBe(2);
    expect(lap.ageCalls()).toEqual([]);
    expect(lap.dockerCalls().filter((l) => /^run /.test(l))).toEqual([]);
  });
});

describe('drill.sh on the real set (R8: DR1-DR12, the last line, --report): two real runs', () => {
  it('the happy run, on the seeded ledger: PASS on DR1-DR11 with DR9 PASS on BOTH instances; DR12 PASS on BOTH -> `DRILL PASSED`, exit 0; --report writes the markdown the lead files; the probe is the only new object', () => {
    plant();
    const report = join(lap.dir, 'drill-report.md');
    const before = beforeOf(SET);
    const r = lap.run('drill.sh', DRILL(['--report', report, ...before]));
    const c = checks(r.out);
    expect({ code: r.code, last: last(r.out), err: r.err.slice(-300) }).toEqual({ code: 0, last: 'DRILL PASSED', err: expect.any(String) });
    for (const id of ['DR1', 'DR2', 'DR3', 'DR4', 'DR5', 'DR6', 'DR7', 'DR8', 'DR10', 'DR11']) expect(c[id]?.kind, `${id}: ${JSON.stringify(c[id])}`).toBe('PASS');
    // R15a: --before at a fixed offset is allowed only if the run still selects the planted set and recovers the base through its WAL: DR4 passes, and the report names that set and the cutoff
    expect(c.DR4?.kind, `DR4: ${JSON.stringify(c.DR4)}`).toBe('PASS');
    // R15: one DR9 line per instance, each PASS with its counts (2 entities, 7 entries, 16 lines: a correction and a tombstoned entity in the seed), every sub-check named in the PASS text, the newest entry's time
    const dr9 = lines(r.out, 'DR9');
    expect(dr9.map((l) => l.kind)).toEqual(['PASS', 'PASS']);
    const COUNTS = '2 entities, 7 entries, 16 lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, ' + TRIGGER_COUNT + ' of ' + TRIGGER_COUNT + ' ledger triggers armed \\(migrations: ' + MIGRATIONS + '\\); newest entry \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ';
    expect(dr9.find((l) => /^"?dump: /.test(l.text))?.text, JSON.stringify(dr9)).toMatch(new RegExp(`^"?dump: ${COUNTS}"?$`));
    expect(dr9.find((l) => /^"?base: /.test(l.text))?.text, JSON.stringify(dr9)).toMatch(new RegExp(`^"?base: ${COUNTS} \\(\\d+ min before ${before[1]}, --before\\)$`)); // L5 on the base only, T and its source named (R15 result texts, exact)
    // POLY-109 ruling §7: one DR12 line per instance, counts only (H27)
    expect(lines(r.out, 'DR12').map((l) => `${l.kind} ${l.text}`).sort()).toEqual(['PASS base: 2 entities, 7 entries chained and verified (verify.sql)', 'PASS dump: 2 entities, 7 entries chained and verified (verify.sql)']);
    expect(c.DR8?.text, 'DR8 counts the one session the stack planted').toMatch(/\b1 sessions? counted/);
    expect(existsSync(report)).toBe(true);
    const md = readFileSync(report, 'utf8');
    expect(md).toMatch(/\d{4}-\d\d-\d\d/); // the date
    // F3 (the repository is public): the filed form holds each object's kind and <TS>, its upload time and its sibling sha256, and every check line; it holds no
    // fileId, no bucket name, no system id and no object key
    expect(md).not.toMatch(/4_zfake_/);
    expect(md).not.toContain('poly-test-bucket');
    expect(md).not.toContain(s.sys);
    expect(md).not.toContain(`${INSTANCE}/`);
    expect(md).not.toMatch(/\b[a-z0-9_-]+\/\d{2}\/(dump|wal|premigration)\//);
    for (const n of Object.keys(SET)) { expect(md).toContain(tsOf(n)); expect(md).toMatch(new RegExp(`\\b${n.split('-')[0]}\\b`)); expect(md).not.toContain(n); }
    for (const id of ['DR1', 'DR2', 'DR3', 'DR4', 'DR5', 'DR6', 'DR7', 'DR8', 'DR9', 'DR10', 'DR11', 'DR12']) expect(md).toContain(id);
    expect(md).toContain(before[1]!); // the cutoff the restore aimed at
    expect(md).toContain(tsOf(Object.keys(SET)[0]!)); // and the set it selected
    expect(lap.dockerCalls().filter((l) => /^run /.test(l)).every((l) => /(^| )--rm( |$)/.test(l))).toBe(true); // an interrupted drill cannot leave a scratch behind
    expect(lap.scratches()).toEqual([]); // scratch containers are removed on exit
    const st = fake.store();
    expect(Object.keys(st).filter((n) => n.startsWith(`${INSTANCE}/drill/probe-`)).length).toBeGreaterThanOrEqual(1); // DR10 ran against a probe
    for (const n of Object.keys(st).filter((k) => !k.startsWith(`${INSTANCE}/drill/`))) expect(st[n], n).toHaveLength(1); // every backup object still has one version (DR1 next time)
    expect(r.out + r.err).not.toContain(APP_KEY);
    expect(r.out + r.err).not.toContain(readFileSync(lap.identity, 'utf8').split('\n').find((l) => l.startsWith('AGE-SECRET-KEY-'))!);
    expect(lap.dockerCalls().join('\n')).not.toContain(lap.identity);
  }, 600_000);

  it('every planted fault at once: DR1 (a second version of the dump plus a hide marker), DR2 (the base sibling lies), DR3 (globals with role passwords), DR10 (a permissive bucket), DR11 (an old dump under a fresh name) -> each FAIL id is in the one output and `DRILL FAILED: …` names them all, exit 1', async () => {
    const f = join(lap.dir, 'globals-with-passwords.age');
    const mk = sh('bash', ['-c', `docker exec ${PROJECT}-postgres-1 pg_dumpall -U postgres --globals-only | grep -v '^CREATE ROLE poly_graph;' | age -r ${s.recipient.trim()} -o '${f}'`]); // F7: one role of roles.sql missing from the dump's globals
    expect(mk.code, mk.err).toBe(0);
    const wait = tsToMs(TS0()) + 75_000 - Date.now(); // the fresh name's <TS> must be more than a minute after the dump's own archive time (DR11)
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    const fresh = msToTs(Date.now() - 5_000);
    plant({ rename: (n) => n.replace(TS0(), fresh), replace: { globals: readFileSync(f) }, siblingWrong: ['base'], uploadedMs: Date.now() - 1_000 });
    const dumpName = Object.keys(SET).find((n) => n.startsWith('dump-'))!.replace(TS0(), fresh);
    plantObject(fake, s.major, 'dump', dumpName, B[Object.keys(B).find((n) => n.startsWith('dump-'))!]!, Date.now()); // DR1: a newer second version WITH its own matching sibling, so it cannot cause DR2
    plantVersion(fake, `${INSTANCE}/${s.major}/dump/${dumpName}`, Buffer.from(''), Date.now() + 1_000, 'hide'); // and a hide marker after it
    plantVersion(fake, `${INSTANCE}/${s.major}/dump/junk`, Buffer.from('junk'), Date.now()); // F1: stray objects under the instance prefix
    plantVersion(fake, `${INSTANCE}/${s.major}/dump/../../x`, Buffer.from('x'), Date.now());
    fake.mode('permissive');
    const r = lap.run('drill.sh', DRILL());
    lastFault = { fresh, dumpName };
    const c = checks(r.out);
    for (const id of ['DR1', 'DR2', 'DR3', 'DR10', 'DR11']) expect({ id, kind: c[id]?.kind, out: r.out.slice(-1500) }).toMatchObject({ id, kind: 'FAIL' });
    expect(r.out + r.err).toMatch(/hide/i);
    // F7: DR6 on the DUMP instance runs BEFORE roles.sql is re-run, so the missing role is seen (or, if the dump instance did not come up, DR6 fails on whichever did)
    expect(c.DR6?.kind, `DR6: ${JSON.stringify(c.DR6)}`).toBe('FAIL');
    expect(c.DR6?.text).toMatch(/poly_graph|DUMP|dump|did not|no restored/i);
    // F5: identifiers (fileIds, the bucket, `<instance>/` keys) are for the operator's terminal on stderr; stdout carries only check lines, the scratch name and the verdict
    expect(r.out).not.toMatch(/4_zfake_/);
    expect(r.out).not.toContain('poly-test-bucket');
    expect(r.out).not.toContain(`${INSTANCE}/`);
    expect(r.err).toMatch(/^version 4_zfake_\d+ /m);
    const dr1 = checks(r.out).DR1!.text;
    expect(dr1).toMatch(/\b2 stray objects?\b/); // F1: loud, with a count and no names
    expect(dr1).toContain('a chosen object has a second version or a hide marker'); // one line, both causes
    expect(r.out).not.toContain('junk');
    expect(r.err).toMatch(/base-\S+ does not match its sha256 sibling/); // DR2 comes from the base sibling alone...
    expect(r.err).not.toMatch(/dump-\S+ does not match its sha256 sibling/); // ...the dump's newest version matches its own sibling
    expect({ code: r.code, last: last(r.out) }).toEqual({ code: 1, last: expect.stringMatching(/^DRILL FAILED: (?=.*\bDR1\b)(?=.*\bDR2\b)(?=.*\bDR3\b)(?=.*\bDR10\b)(?=.*\bDR11\b)/) });
    expect(lap.scratches()).toEqual([]);
  }, 900_000);
});

describe('each fault is proven by its own mutant (architect verdict read): the same fixture, the scratch start refused, one line of the script mutated', () => {
  const NOSCRATCH = { POLY99_SCRATCH_FAIL: '1' };
  async function faultFixture() {
    const f = join(lap.dir, 'globals-with-passwords.age');
    const mk = sh('bash', ['-c', `docker exec ${PROJECT}-postgres-1 pg_dumpall -U postgres --globals-only | age -r ${s.recipient.trim()} -o '${f}'`]);
    expect(mk.code, mk.err).toBe(0);
    const wait = tsToMs(TS0()) + 75_000 - Date.now();
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    const fresh = msToTs(Date.now() - 5_000);
    plant({ rename: (n) => n.replace(TS0(), fresh), replace: { globals: readFileSync(f) }, siblingWrong: ['base'], uploadedMs: Date.now() - 1_000 });
    const dumpName = Object.keys(SET).find((n) => n.startsWith('dump-'))!.replace(TS0(), fresh);
    plantObject(fake, s.major, 'dump', dumpName, B[Object.keys(B).find((n) => n.startsWith('dump-'))!]!, Date.now());
    plantVersion(fake, `${INSTANCE}/${s.major}/dump/${dumpName}`, Buffer.from(''), Date.now() + 1_000, 'hide');
    plantVersion(fake, `${INSTANCE}/${s.major}/dump/junk`, Buffer.from('junk'), Date.now());
    plantVersion(fake, `${INSTANCE}/${s.major}/dump/../../x`, Buffer.from('x'), Date.now());
  }
  it('DR2 RED ON THE FAULT: a mutant without the sibling comparison (`if [ "$got" != "$want" ]`) reports no DR2 FAIL on the lying base sibling; the real run does', async () => {
    await faultFixture();
    const real = lap.run('drill.sh', DRILL(), { env: NOSCRATCH });
    expect(checks(real.out).DR2?.kind).toBe('FAIL');
    const m = lap.mutantInfra('backup/restore-lib.sh', /if \[ "\$got" != "\$want" \]; then/, 'if false; then');
    const mut = lap.run('drill.sh', DRILL(), { infra: m, env: NOSCRATCH });
    expect(checks(mut.out).DR2?.kind).toBe('PASS');
  }, 300_000);
  it('DR1 RED ON THE FAULT: a mutant without the two-version line (`# T10`) keeps the stray text but loses the second-version cause; the real run has both', async () => {
    await faultFixture();
    const m = lap.mutantInfra('backup/restore-lib.sh', /^.*# T10\s*$/m, ':');
    const mut = lap.run('drill.sh', DRILL(), { infra: m, env: NOSCRATCH });
    const t = checks(mut.out).DR1!.text;
    expect(t).toMatch(/\b2 stray objects?\b/);
    expect(t).not.toContain('a chosen object has a second version or a hide marker');
  }, 300_000);
});

describe('DR8 on real tables (architect, ruling R11 correction): the stack applied the migration chain and planted one session with its handle', () => {
  const NOMUT = { POLY99_NONE: '' };
  void NOMUT;
  const run = (mut: { file: string; from: RegExp; to: string }) => {
    plant();
    const m = lap.mutantInfra(mut.file, mut.from, mut.to);
    return lap.run('drill.sh', DRILL(), { infra: m });
  };
  const SQL = (q: string) => `docker exec "$SC_DUMP" psql -U postgres -X -d polycarpic -c "${q}" > /dev/null`;
  it('a mutant that deletes the handle in the dump scratch makes DR8 FAIL (a session without its handle)', () => {
    const r = run({ file: 'drill.sh', from: /^(\s*)if restore_dump; then SC_DUMP=\$SC; else SC_DUMP=''; fi\s*$/m, to: `$1if restore_dump; then SC_DUMP=$SC; else SC_DUMP=''; fi; [ -z "$SC_DUMP" ] || ${SQL('DELETE FROM app.session_handle')}` });
    expect({ kind: checks(r.out).DR8?.kind, out: r.out.slice(-900) }).toMatchObject({ kind: 'FAIL' });
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR8\b/);
  }, 600_000);
  it('a mutant that drops the tables in the dump scratch makes DR8 FAIL and names them', () => {
    const r = run({ file: 'drill.sh', from: /^(\s*)if restore_dump; then SC_DUMP=\$SC; else SC_DUMP=''; fi\s*$/m, to: `$1if restore_dump; then SC_DUMP=$SC; else SC_DUMP=''; fi; [ -z "$SC_DUMP" ] || ${SQL('DROP TABLE app.session_handle; DROP TABLE public.session CASCADE')}` });
    const c = checks(r.out);
    expect(c.DR8?.kind).toBe('FAIL');
    expect(c.DR8?.text).toMatch(/public\.session/);
    expect(c.DR8?.text).toMatch(/app\.session_handle/);
  }, 600_000);
  it('a mutant that loads the dump data-only makes DR8 FAIL (INFRA F4: the whole dump, never data-only)', () => {
    const r = run({ file: 'backup/restore-lib.sh', from: /pg_restore -U postgres --create -d postgres/, to: 'pg_restore -U postgres --data-only -d postgres' });
    expect({ kind: checks(r.out).DR8?.kind, out: r.out.slice(-900) }).toMatchObject({ kind: 'FAIL' });
  }, 600_000);
});

describe('F6(a): a check that did not run fails the verdict, whichever way it went missing (seceng)', () => {
  const NOSCRATCH = { POLY99_SCRATCH_FAIL: '1' };
  it('a mutant that deletes the DR10 block (the probe and its result lines) ends `DRILL FAILED` and names DR10 as not run', () => {
    plant();
    const m = lap.mutantInfra('drill.sh', /^if \[ "\$prc" != 0 \]; then[\s\S]*?^fi$/m, ':');
    const r = lap.run('drill.sh', DRILL(), { infra: m, env: NOSCRATCH });
    expect(checks(r.out).DR10).toMatchObject({ kind: 'FAIL', text: expect.stringContaining('did not run') }); // the verdict itself reports it
    expect(r.code).toBe(1);
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR10\b/);
    expect(r.out + r.err).toMatch(/DR10 did not run/);
  }, 300_000);
  it('F8: a mutant that replaces DR10\'s block with `res SKIP DR10 "probe not run"`, on an otherwise clean real run, ends `DRILL FAILED: DR10` (exit 1): a SKIP on a run with no failure is itself a failure unless it is DR9; the happy run itself ends `DRILL PASSED`', () => {
    plant();
    const m = lap.mutantInfra('drill.sh', /^if \[ "\$prc" != 0 \]; then[\s\S]*?^fi$/m, 'res SKIP DR10 "probe not run"');
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: m });
    const c = checks(r.out);
    expect(c.DR10).toMatchObject({ kind: 'FAIL', text: expect.stringContaining('skipped without a failure') }); // the verdict turns the SKIP into a FAIL line
    expect(r.out).toMatch(/^SKIP DR10 probe not run$/m); // and the mutant did what it says
    expect(Object.entries(c).filter(([id, v]) => id !== 'DR10' && v.kind === 'FAIL')).toEqual([]); // no other failure to hide behind
    expect({ code: r.code, last: last(r.out) }).toEqual({ code: 1, last: expect.stringMatching(/^DRILL FAILED: .*\bDR10\b/) });
  }, 600_000);
  it('a mutant whose DR5/DR6 loop silently skips the BASE instance, while both restores succeed, ends `DRILL FAILED` naming DR5 and DR6 (one result per instance is required)', () => {
    plant();
    const m = lap.mutantInfra('drill.sh', /for which in DUMP BASE; do/, 'for which in DUMP; do');
    const r = lap.run('drill.sh', DRILL(), { infra: m });
    expect(checks(r.out).DR4?.kind).toBe('PASS'); // the base did recover: only the loop lost an instance
    expect(r.code).toBe(1);
    expect(last(r.out)).toMatch(/^DRILL FAILED: (?=.*\bDR5\b)(?=.*\bDR6\b)/);
  }, 600_000);
});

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
      expect(l?.text).not.toMatch(/\bL[0-3]\b|\bL5\b/); // nothing else is wrong with the ledger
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

  // POLY-223 ruling §6, §8.12, A1.3 (seceng SC7). The seeded stack is migrated past 0058, so its rows are version 2. A restore from before the cut-over
  // and a chain holding both versions are made inside the restored copies: every chain row with journal_number <= k is re-hashed at version 1 and every
  // later row at version 2 (each from its own rows, written here in SQL from ENCODING.md), the heads moved; for "before 0058" the link table is dropped.
  const rehash = (k: number) => `SET TimeZone = 'UTC';
CREATE TEMP TABLE qa_was AS SELECT tgrelid::regclass::text AS rel, tgname FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'A' AND tgrelid IN ('public.journal_chain'::regclass, 'public.entity_journal_counter'::regclass);
ALTER TABLE public.journal_chain DISABLE TRIGGER USER; ALTER TABLE public.entity_journal_counter DISABLE TRIGGER USER;
DO $qa$
DECLARE e uuid; r public.journal_entry; prev bytea; hf bytea; ob bytea; lf bytea; n bigint; v text;
BEGIN
  FOR e IN SELECT DISTINCT entity_id FROM public.journal_chain LOOP
    prev := sha256(convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || uuid_send(e));
    FOR r IN SELECT j.* FROM public.journal_entry j JOIN public.journal_chain c ON c.entry_id = j.id WHERE j.entity_id = e ORDER BY j.journal_number LOOP
      v := CASE WHEN r.journal_number <= ${k} THEN '1' ELSE '2' END;
      SELECT count(*) INTO n FROM public.journal_line l WHERE l.entry_id = r.id;
      SELECT string_agg(coalesce(int4send(octet_length(convert_to(f.value, 'UTF8'))) || convert_to(f.value, 'UTF8'), int4send(-1)), ''::bytea ORDER BY f.position) INTO hf
        FROM unnest(ARRAY[v, r.entity_id::text, r.journal_number::text, r.id::text,
          CASE WHEN isfinite(r.posting_date) THEN extract(year FROM r.posting_date)::int::text || to_char(r.posting_date::timestamp, '-MM-DD') ELSE r.posting_date::text END,
          r.description, r.actor_kind, r.actor_id::text, r.reverses_entry_id::text, r.replaces_entry_id::text, r.source_ref,
          CASE WHEN isfinite(r.created_at) THEN extract(year FROM r.created_at AT TIME ZONE 'UTC')::int::text || to_char(r.created_at AT TIME ZONE 'UTC', '-MM-DD"T"HH24:MI:SS.US"Z"') ELSE r.created_at::text END,
          n::text]) WITH ORDINALITY AS f(value, position);
      ob := ''::bytea;
      IF v = '2' THEN
        SELECT int4send(octet_length(convert_to(count(*)::text, 'UTF8'))) || convert_to(count(*)::text, 'UTF8')
               || coalesce(string_agg(int4send(36) || convert_to(o.original_id::text, 'UTF8'), ''::bytea ORDER BY o.original_id), ''::bytea)
          INTO ob FROM public.journal_entry_original o WHERE o.entity_id = e AND o.entry_id = r.id;
      END IF;
      SELECT string_agg(coalesce(int4send(octet_length(convert_to(f.value, 'UTF8'))) || convert_to(f.value, 'UTF8'), int4send(-1)), ''::bytea ORDER BY l.line_no, l.id, f.position) INTO lf
        FROM public.journal_line l CROSS JOIN LATERAL unnest(ARRAY[l.line_no::text, l.id::text, l.entry_id::text, l.entity_id::text, l.account_id::text, l.currency,
          l.native_amount::text, l.base_amount::text, l.fx_rate::text, l.memo]) WITH ORDINALITY AS f(value, position) WHERE l.entry_id = r.id;
      UPDATE public.journal_chain SET alg_version = v::smallint, prev_hash = prev, entry_hash = sha256(prev || hf || ob || coalesce(lf, ''::bytea)) WHERE entry_id = r.id
        RETURNING entry_hash INTO prev;
    END LOOP;
    UPDATE public.entity_journal_counter SET head_hash = prev WHERE entity_id = e;
  END LOOP;
END $qa$;
DO $on$ DECLARE t record; BEGIN FOR t IN SELECT rel, tgname FROM qa_was LOOP EXECUTE format('ALTER TABLE %s ENABLE ALWAYS TRIGGER %I', t.rel, t.tgname); END LOOP; END $on$;
`;
  /** Run a SQL file in a restored copy (the file sits in the laptop checkout; psql reads it on stdin, so no shell quoting touches it). */
  const fileIn = (which: 'dump' | 'base', sql: string) => {
    const f = join(lap.dir, `qa-223-${which}-${Math.random().toString(36).slice(2, 8)}.sql`);
    writeFileSync(f, `\\set ON_ERROR_STOP on\n${sql}`);
    return `docker exec -i "$SC_${which.toUpperCase()}" psql -U postgres -X -q -d polycarpic < '${f}' > /dev/null`;
  };
  const tamperedFile = (o: { dump?: string; base?: string }) => {
    let m = '';
    const put = (line: RegExp, to: string) => { m = m ? lap.mutantInfraFrom(m, 'drill.sh', line, to) : lap.mutantInfra('drill.sh', line, to); };
    if (o.dump) put(DUMP_LINE, `$1if restore_dump; then SC_DUMP=$SC; else SC_DUMP=''; fi; [ -z "$SC_DUMP" ] || ${fileIn('dump', o.dump).replace(/\$/g, '$$$$')}`);
    if (o.base) put(BASE_LINE, `$1if restore_base; then SC_BASE=$SC; else SC_BASE=''; fi; [ -z "$SC_BASE" ] || ${fileIn('base', o.base).replace(/\$/g, '$$$$')}`);
    return m;
  };
  const LOOK_BEFORE_0058 = `DROP TABLE public.journal_entry_original CASCADE; DROP TRIGGER journal_chain_10_version ON public.journal_chain;
DELETE FROM drizzle.__drizzle_migrations WHERE id = (SELECT max(id) FROM drizzle.__drizzle_migrations);`;
  const BEFORE_0058 = `${rehash(1_000_000)} ${LOOK_BEFORE_0058}`;
  const dr9Of = (out: string, inst: string) => lines(out, 'DR9').find((l) => new RegExp(`^"?${inst}: `).test(l.text));

  it('SC7, §8.12: the happy run on the seeded (post-0058) stack names verify.sql on both instances', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)));
    expect(dr12(r.out), r.out.slice(-1800)).toEqual(['base', 'dump'].map((i) => `PASS ${i}: 2 entities, 7 entries chained and verified (verify.sql)`));
  }, 600_000);
  it('SC7, §8.12, A2.5: a restore from before 0058 (58 migrations, every row version 1, no link table, no version guard): PASS DR9 with 138 of 138 armed (migrations: 58) and PASS DR12 (verify-v1.sql) on both  [red if: the picker inverted, verify.sql picked for a link-less copy, or the tag filter inverted]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: BEFORE_0058, base: BEFORE_0058 }) });
    expect(dr12(r.out), r.out.slice(-1800)).toEqual(['base', 'dump'].map((i) => `PASS ${i}: 2 entities, 7 entries chained and verified (verify-v1.sql)`));
    expect(lines(r.out, 'DR9').map((l) => l.kind), r.out.slice(-1800)).toEqual(['PASS', 'PASS']);
    expect(UNTAGGED_COUNT).toBe(138);
    for (const i of ['dump', 'base']) expect(dr9Of(r.out, i)?.text).toContain(`, ${UNTAGGED_COUNT} of ${UNTAGGED_COUNT} ledger triggers armed (migrations: ${MIGRATIONS - 1}); newest entry `);
  }, 600_000);
  it('SC7, AC 6: a chain holding both versions (rows 1–2 at version 1, the rest at 2) reads PASS (verify.sql) on both instances', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: rehash(2), base: rehash(2) }) });
    expect(dr12(r.out), r.out.slice(-1800)).toEqual(['base', 'dump'].map((i) => `PASS ${i}: 2 entities, 7 entries chained and verified (verify.sql)`));
  }, 600_000);
  it('SC7, A1.3, A2.6: a dump rewritten to look pre-0058 (row 59 deleted, link table and version guard dropped) that keeps its version-2 rows: DR9 PASSes it (138 of 138), DR12 FAILs it (verify-v1.sql reports unknown_alg); the other copy PASSes  [red if: the picker hides a v2 row]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: LOOK_BEFORE_0058 }) });
    expect(dr9Of(r.out, 'dump')?.text, r.out.slice(-1800)).toContain(`${UNTAGGED_COUNT} of ${UNTAGGED_COUNT} ledger triggers armed (migrations: ${MIGRATIONS - 1})`);
    const got = dr12(r.out);
    expect(got.find((l) => l.startsWith('FAIL dump:')), r.out.slice(-1800)).toMatch(/^FAIL dump: 2 of 2 entities break \(unknown_alg x2\)/);
    expect(got).toContain('PASS base: 2 entities, 7 entries chained and verified (verify.sql)');
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR12\b/);
  }, 600_000);
  it('A2.5: a post-0058 dump with journal_chain_10_version dropped: FAIL DR9 on dump naming it, without its @59 tag; base PASSes  [red if: the tag hides a required trigger]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: 'DROP TRIGGER journal_chain_10_version ON public.journal_chain;' }) });
    const d = lines(r.out, 'DR9');
    expect(d.find((l) => /^"?dump: /.test(l.text)), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL' });
    expect(dr9Of(r.out, 'dump')!.text).toContain('L4 a ledger trigger is missing or not ENABLE ALWAYS: journal_chain.journal_chain_10_version (mode absent)');
    expect(dr9Of(r.out, 'dump')!.text).not.toContain('@59');
    expect(d.find((l) => /^"?base: /.test(l.text))?.kind).toBe('PASS');
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR9\b/);
  }, 600_000);
  it('A2.3: the link table dropped while the record says 59: FAIL DR9 "the migration record (59) and the schema disagree (journal_entry_original absent)"  [red if: a schema missing its table passes on the record alone]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: 'DROP TABLE public.journal_entry_original CASCADE;' }) });
    expect(dr9Of(r.out, 'dump'), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL' });
    expect(dr9Of(r.out, 'dump')!.text).toContain(`L4 the migration record (${MIGRATIONS}) and the schema disagree (journal_entry_original absent)`);
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR9\b/);
  }, 600_000);
  it('A2.3: the record says 58 while the link table is present: FAIL DR9 "the migration record (58) and the schema disagree (journal_entry_original present)"  [red if: a record lowered to skip the 9 triggers passes]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: 'DELETE FROM drizzle.__drizzle_migrations WHERE id = (SELECT max(id) FROM drizzle.__drizzle_migrations);' }) });
    expect(dr9Of(r.out, 'dump'), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL' });
    expect(dr9Of(r.out, 'dump')!.text).toContain(`L4 the migration record (${MIGRATIONS - 1}) and the schema disagree (journal_entry_original present)`);
  }, 600_000);
  it('A2.2: the migration count unreadable (the record table dropped): FAIL DR9 "<inst>: L4 could not be read; newest entry …", not an early return  [red if: the count is assumed, or the line stops before newest entry]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: 'DROP TABLE drizzle.__drizzle_migrations;' }) });
    expect(dr9Of(r.out, 'dump'), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL' });
    expect(dr9Of(r.out, 'dump')!.text).toMatch(/^"?dump: L4 could not be read; newest entry \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ"?$/);
  }, 600_000);
  it('SC7, §8.12: verify.sql missing from the checkout: FAIL (verifier file missing) on the instance that needs it; a link-less instance still PASSes on verify-v1.sql', () => {
    plant();
    const file = join(lap.dir, 'packages', 'ledger', 'chain', 'verify.sql');
    renameSync(file, `${file}.away`);
    try {
      const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ base: BEFORE_0058 }) });
      expect(dr12(r.out), r.out.slice(-1800)).toEqual(['FAIL dump: the chain could not be read (verifier file missing)', 'PASS base: 2 entities, 7 entries chained and verified (verify-v1.sql)']);
      expect(r.err).not.toMatch(/No such file|unbound variable|syntax error/);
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
