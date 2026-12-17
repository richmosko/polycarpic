// POLY-190 C10 (ruling §4, seceng S10, S11): the deploy gate reads the ENABLE ALWAYS list from infra/backup/always-triggers.txt, the one list the drill
// reads too. gate-check.sh resolves the file beside its own directory (../backup/always-triggers.txt), so a planted list is a copy of the two gate files
// in a scratch tree with its own backup/always-triggers.txt. Expected texts are the ruling's. Titles end [red if: <fault>].
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must, psql, ROOT, server } from './helpers/pg';

const LIST = join(ROOT, 'infra', 'backup', 'always-triggers.txt');
const LINE = /^(public|app)\.[a-z0-9_]+:[a-z0-9_]+(@[0-9]+)?$/;
const FIVE = ['app.sign_in_record:sign_in_record_05_refuse', 'app.sign_in_record:sign_in_record_10_immutable', 'app.sign_in_record:sign_in_record_no_truncate',
  'app.tx_identity:tx_identity_no_truncate', 'public.session:session_80_sign_in_record'];
const UNREADABLE = 'gate: error (trigger list unreadable)';

let dir: string;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'poly190-gate-')); });
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

const realList = (): string => readFileSync(LIST, 'utf8');
const psqlCmd = (db: string): string[] => {
  const s = server();
  return s.container ? ['docker', 'exec', '-i', s.container, 'psql', '-U', 'postgres', '-d', db] : ['psql', s.superUrl.replace(/\/[^/]*$/, `/${db}`)];
};
/** gate-check.sh from a scratch tree whose list is `list` (null: no file). */
function gateWith(db: string, list: string | null) {
  const t = mkdtempSync(join(dir, 'tree-'));
  mkdirSync(join(t, 'postgres'));
  mkdirSync(join(t, 'backup'));
  for (const f of ['gate-check.sh', 'gate-check.sql']) copyFileSync(join(ROOT, 'infra', 'postgres', f), join(t, 'postgres', f));
  if (list !== null) writeFileSync(join(t, 'backup', 'always-triggers.txt'), list);
  const r = spawnSync('sh', [join(t, 'postgres', 'gate-check.sh'), ...psqlCmd(db)], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}
const gate = (db: string) => {
  const r = spawnSync('sh', [join(ROOT, 'infra', 'postgres', 'gate-check.sh'), ...psqlCmd(db)], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};

describe('the one list file', () => {
  it('infra/backup/always-triggers.txt exists, every line matches the pattern, no duplicate, no blank, no CR, and it ends with one newline  [red if: the list is not a file]', () => {
    const text = realList();
    expect(text.endsWith('\n') && !text.endsWith('\n\n'), 'one final newline').toBe(true);
    expect(text).not.toContain('\r');
    const lines = text.slice(0, -1).split('\n');
    expect(lines.filter((l) => !LINE.test(l))).toEqual([]);
    expect(lines.filter((l, i) => lines.indexOf(l) !== i)).toEqual([]);
  });
  it('the five auth triggers are on it at @64  [red if: one is left off, or untagged]', () => {
    const lines = realList().trim().split('\n');
    for (const t of FIVE) expect(lines, t).toContain(`${t}@64`);
  });
});

describe('the gate reads the list (S11): an unreadable list stops it', () => {
  it('the real list on the migrated schema: gate: pass  [red if: the gate cannot read the bundle\'s list]', () => {
    expect(gate(cloneMigrated()).out).toBe('gate: pass');
  });
  it.each([
    ['empty', ''], ['missing', null], ['one CRLF line', () => realList().replace('\n', '\r\n')], ['one blank line', () => realList().replace('\n', '\n\n')],
    ['one duplicate', () => { const l = realList().split('\n'); return [l[0], ...l].join('\n'); }], ['a comment line', () => `# ledger triggers\n${realList()}`],
    ['a line off the pattern', () => `${realList()}public.journal_entry journal_entry_05_refuse\n`],
  ] as const)('%s: exit 1 and "gate: error (trigger list unreadable)"  [red if: the gate passes on a list it cannot read]', (_, list) => {
    const g = gateWith(cloneMigrated(), typeof list === 'function' ? list() : list);
    expect(g.code, g.out).toBe(1);
    expect(g.out.split('\n')).toContain(UNREADABLE);
    expect(g.out).not.toContain('gate: pass');
  });
  it('gate-check.sql run with no -v always_triggers exits non-zero (fails closed)  [red if: an unset variable reads as an empty list]', () => {
    const db = cloneMigrated();
    const s = server();
    const sql = readFileSync(join(ROOT, 'infra', 'postgres', 'gate-check.sql'), 'utf8');
    expect(sql).toContain(":'always_triggers'");
    const r = spawnSync(s.container ? 'docker' : 'psql', s.container ? ['exec', '-i', s.container, 'psql', '-U', 'postgres', '-d', db, '-X', '-tA', '-v', 'ON_ERROR_STOP=1', '-f', '-'] : [s.superUrl.replace(/\/[^/]*$/, `/${db}`), '-X', '-tA', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { input: sql, encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain('gate: pass');
  });
});

describe('the gate\'s two trigger steps (C10, S10, S11b)', () => {
  it('a listed ledger trigger set ENABLE (O): "FAIL trigger journal_entry_05_refuse on public.journal_entry: tgenabled = O, not A", reported once  [red if: the list step does not read the file]', () => {
    const db = cloneMigrated();
    must('ALTER TABLE public.journal_entry ENABLE TRIGGER journal_entry_05_refuse', db);
    const g = gate(db);
    expect(g.code).toBe(1);
    expect(g.out.split('\n').filter((l) => l.includes('journal_entry_05_refuse'))).toEqual(['FAIL trigger journal_entry_05_refuse on public.journal_entry: tgenabled = O, not A']);
  });
  it('a listed trigger dropped: "…: missing"  [red if: a missing trigger is skipped]', () => {
    const db = cloneMigrated();
    must('DROP TRIGGER ledger_account_46_contra ON public.ledger_account', db);
    expect(gate(db).out.split('\n')).toContain('FAIL trigger ledger_account_46_contra on public.ledger_account: missing');
  });
  it.each(FIVE)('C10: %s is ENABLE ALWAYS, and set ENABLE (O) it fails the gate  [red if: the trigger stays mode O, or the gate keeps it on the O-list]', (entry) => {
    const [tbl, name] = entry.split(':') as [string, string];
    const db = cloneMigrated();
    expect(must(`SELECT tgenabled FROM pg_trigger WHERE tgrelid = '${tbl}'::regclass AND tgname = '${name}'`, db).rows).toEqual([['A']]);
    must(`ALTER TABLE ${tbl} ENABLE TRIGGER ${name}`, db);
    expect(gate(db).out.split('\n')).toContain(`FAIL trigger ${name} on ${tbl}: tgenabled = O, not A`);
  });
  it('S11b: a short list (journal_entry_05_refuse left off) with that trigger set ENABLE (O): "FAIL trigger journal_entry_05_refuse on public.journal_entry: not on the list, tgenabled = O, not A"  [red if: the gate trusts the list alone]', () => {
    const db = cloneMigrated();
    must('ALTER TABLE public.journal_entry ENABLE TRIGGER journal_entry_05_refuse', db);
    const short = realList().split('\n').filter((l) => !l.startsWith('public.journal_entry:journal_entry_05_refuse')).join('\n');
    const g = gateWith(db, short);
    expect(g.code).toBe(1);
    expect(g.out.split('\n').filter((l) => l.includes('journal_entry_05_refuse'))).toEqual(['FAIL trigger journal_entry_05_refuse on public.journal_entry: not on the list, tgenabled = O, not A']);
  });
  it('S11b: an off-list trigger in mode A on a ledger table passes the gate (only a non-A off-list one fails)  [red if: the second step fails every off-list trigger]', () => {
    const db = cloneMigrated();
    const short = realList().split('\n').filter((l) => !l.startsWith('public.journal_entry:journal_entry_05_refuse')).join('\n');
    expect(gateWith(db, short).out).toBe('gate: pass');
  });
});

describe('S10: the five refuse in replica mode too', () => {
  const inReplica = (db: string, stmt: string) => psql(`BEGIN; SET LOCAL session_replication_role = replica; ${stmt}; ROLLBACK;`, db);
  let db: string;
  beforeAll(() => {
    db = cloneMigrated();
    // One sign-in record to change, planted as gate-check.test.ts plants one (replica mode, the SET LOCAL inside the batch's transaction).
    must(`BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO app.sign_in_record (kind, user_id, session_id, created_at) VALUES ('session', gen_random_uuid(), gen_random_uuid(), now()); COMMIT;`, db);
  });
  it.each([
    ['UPDATE app.sign_in_record SET created_at = created_at', '42501', 'the sign-in record is append-only'],
    ['DELETE FROM app.sign_in_record', '42501', 'the sign-in record is append-only'],
    ['TRUNCATE app.sign_in_record', null, 'TRUNCATE'],
    ['TRUNCATE app.tx_identity', null, 'TRUNCATE'],
  ] as const)('under session_replication_role = replica, "%s" is refused  [red if: its trigger is mode O]', (stmt, code, text) => {
    const r = inReplica(db, stmt);
    expect(r.ok, `${stmt} went through in replica mode`).toBe(false);
    if (code) expect(r.sqlstate).toBe(code);
    expect(r.err).toContain(text);
  });
  it('the row trigger alone refuses too: with sign_in_record_05_refuse (statement) set to O, the UPDATE is still refused in replica mode  [red if: sign_in_record_10_immutable is mode O]', () => {
    const r = inReplica(db, `ALTER TABLE app.sign_in_record ENABLE TRIGGER sign_in_record_05_refuse; UPDATE app.sign_in_record SET created_at = created_at`);
    expect([r.ok, r.sqlstate]).toEqual([false, '42501']);
    expect(r.err).toContain('the sign-in record is append-only');
  });
});
