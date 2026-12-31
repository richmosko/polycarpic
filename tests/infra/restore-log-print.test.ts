// POLY-315 (POLY-190 advice A7): on a failed start, scratch_wait prints the scratch server's last log lines. That is safe only while the print
// runs before anything is loaded into the server: after pg_restore, COPY or the roles file, an ERROR line can carry a row value. So the log is
// read in scratch_wait and nowhere else, scratch_wait is called only on the line after the server starts, and the print lets through neither a
// DETAIL, STATEMENT, CONTEXT or HINT line nor a byte outside printable ASCII. No container: scratch_wait runs with a `docker` that never
// becomes ready and a planted log.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const INFRA = join(dirname(new URL(import.meta.url).pathname), '..', '..', 'infra');
const LOG = '/tmp/postgres.log';
const dir = mkdtempSync(join(tmpdir(), 'poly315-log-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function files(root: string): string[] {
  return readdirSync(root).flatMap((n) => { const p = join(root, n); return statSync(p).isDirectory() ? files(p) : [p]; });
}
/** every line of a file under infra/ that holds the needle, as "path:line" -> text */
function hits(needle: RegExp): { at: string; file: string; n: number; text: string }[] {
  return files(INFRA).flatMap((f) => {
    const rel = relative(INFRA, f);
    return readFileSync(f, 'latin1').split('\n').flatMap((text, i) => (needle.test(text) ? [{ at: `${rel}:${i + 1}`, file: rel, n: i, text }] : []));
  });
}
const lib = readFileSync(join(INFRA, 'backup', 'restore-lib.sh'), 'utf8').split('\n');
/** the lines of scratch_wait, from its definition to the closing brace */
function waitBody(): { from: number; to: number } {
  const from = lib.findIndex((l) => l.startsWith('scratch_wait() {'));
  const to = lib.findIndex((l, i) => i > from && l === '}');
  if (from < 0 || to < 0) throw new Error('cannot find scratch_wait in restore-lib.sh');
  return { from, to };
}

describe('the scratch server log is read in scratch_wait only', () => {
  it('the log path is named twice under infra/: the server writes it, scratch_wait reads it', () => {
    const found = hits(/postgres\.log/);
    expect(found.map((h) => h.file), 'files that name the scratch log').toEqual(['backup/restore-lib.sh', 'backup/restore-lib.sh']);
    const [write, read] = found;
    expect(write.text.startsWith('scratch_postgres() {') && write.text.includes(`> ${LOG} 2>&1`), `the write is scratch_postgres: ${write.at}`).toBe(true);
    const body = waitBody();
    expect(read.n > body.from && read.n < body.to, `the read is inside scratch_wait: ${read.at}`).toBe(true);
  });
  it('no other line under infra/ reads a file of the scratch data directory or a log in /tmp of the scratch', () => {
    const body = waitBody();
    const reads = hits(/docker exec[^|;]*"\$SC"[^|;]*\b(cat|tail|head|less|grep)\s+[^>|;]*(\/tmp\/|pgdata|\.log)/).filter((h) => !(h.file === 'backup/restore-lib.sh' && h.n > body.from && h.n < body.to));
    expect(reads.map((h) => `${h.at}: ${h.text.trim()}`), 'a read of the scratch server\'s files outside scratch_wait').toEqual([]);
  });
});

describe('scratch_wait is called straight after the server starts, before any load', () => {
  const calls = hits(/\bscratch_wait\b/).filter((h) => !h.text.startsWith('scratch_wait() {') && !/^\s*#/.test(h.text) && !/#[^'"]*\bscratch_wait\b/.test(h.text));
  it('both restore paths call it', () => {
    expect(calls.map((h) => h.file), 'callers of scratch_wait').toEqual(['backup/restore-lib.sh', 'backup/restore-lib.sh']);
  });
  it.each(calls.map((h) => [h.at, h] as const))('%s follows scratch_postgres on the line before', (_at, h) => {
    expect(h.text.trim(), 'the call').toBe('scratch_wait || return 1');
    expect(lib[h.n - 1].trim(), `the line before ${h.at} starts the server`).toBe('scratch_postgres || return 1');
  });
  it('in the dump path nothing is sent to the server before the wait', () => {
    const from = lib.findIndex((l) => l.startsWith('restore_dump() {'));
    const wait = lib.findIndex((l, i) => i > from && l.trim() === 'scratch_wait || return 1');
    const before = lib.slice(from, wait).join('\n');
    expect(from >= 0 && wait > from, 'restore_dump and its wait are found').toBe(true);
    for (const load of ['psql', 'pg_restore', 'plain_stream', 'docker exec -i']) expect(before.includes(load), `${load} before the wait in restore_dump`).toBe(false);
  });
});

const PREFIX = '2026-12-31 00:00:00.000 UTC [61]';
const KEPT = [`${PREFIX} LOG:  starting PostgreSQL`, `${PREFIX} WARNING:  could not open statistics file`, `${PREFIX} ERROR:  could not open file "pg_wal/000000010000000000000001"`,
  `${PREFIX} FATAL:  could not access status of transaction 0`, `${PREFIX} PANIC:  could not locate a valid checkpoint record`];
const DROPPED = [`${PREFIX} DETAIL:  Key (name)=(MARK-DETAIL) already exists.`, `${PREFIX} STATEMENT:  INSERT INTO ledger_account VALUES ('MARK-STATEMENT')`,
  `${PREFIX} CONTEXT:  COPY ledger_account, line 1: "MARK-CONTEXT"`, `${PREFIX} HINT:  MARK-HINT`, `\tVALUES ('MARK-CONTINUED')`, 'MARK-BARE line with no level'];

/** scratch_wait against a server that never answers; -> what it printed, its return code and how many times it asked */
function wait(log: Buffer | string | null): { err: string[]; code: number | null; asked: number } {
  const file = join(dir, `log-${Math.random().toString(36).slice(2)}`);
  if (log !== null) writeFileSync(file, log);
  const script = [
    'set -euo pipefail', 'PROG=restore.sh HERE=$1 SC=scratch-x', '. "$HERE/backup/restore-lib.sh"',
    'sleep() { :; }', // 90 waits of 2 s otherwise
    'ASKED=$2.asked; : > "$ASKED"',
    'docker() { case "$*" in *pg_is_in_recovery*) echo x >> "$ASKED"; return 1 ;; *"cat /tmp/postgres.log"*) cat "$2file" ;; *) echo "UNEXPECTED docker $*" >&2; return 1 ;; esac; }'.replace('$2file', '$LOGFILE'),
    'LOGFILE=$2', 'rc=0; scratch_wait || rc=$?', 'echo "RC $rc"',
  ].join('\n');
  const r = spawnSync('bash', ['-c', script, 'wait', INFRA, file], { encoding: 'latin1', timeout: 20_000 });
  let asked = 0;
  try { asked = readFileSync(`${file}.asked`, 'utf8').split('\n').filter(Boolean).length; } catch { /* the script did not get that far */ }
  return { err: (r.stderr ?? '').split('\n').filter(Boolean), code: Number(/RC (\d+)/.exec(r.stdout ?? '')?.[1] ?? NaN), asked };
}

describe('what scratch_wait prints when the server never becomes ready', () => {
  it('it asks 90 times, says so, returns 1 and prints the five kinds of server line', () => {
    const r = wait(KEPT.join('\n') + '\n');
    expect(r.code, 'return code').toBe(1);
    expect(r.asked, 'readiness checks').toBe(90);
    expect(r.err[0], 'the first line is its own').toBe('restore.sh: the scratch Postgres did not become ready');
    expect(r.err.slice(1), 'the server lines, in order').toEqual(KEPT);
  });
  it('a DETAIL, STATEMENT, CONTEXT or HINT line, a continued line and a line with no level are not printed', () => {
    const mixed = KEPT.flatMap((k, i) => [k, DROPPED[i], DROPPED[DROPPED.length - 1 - i]]).join('\n') + '\n';
    const r = wait(mixed);
    expect(r.err.slice(1), 'only the server lines').toEqual(KEPT);
    expect(r.err.join('\n').includes('MARK-'), 'a value from a dropped line was printed').toBe(false);
  });
  // no NUL byte here: with one, grep calls the log a binary file and prints none of its lines (noted on POLY-245)
  it('a byte outside printable ASCII is printed as a question mark', () => {
    const raw = Buffer.concat([Buffer.from(`${PREFIX} FATAL:  bad `), Buffer.from([0x1b, 0x5b, 0x32, 0x4a, 0x0d, 0x07, 0xc3, 0xa9, 0x7f, 0x9b]), Buffer.from(' end\n')]);
    const r = wait(raw);
    expect(r.err.slice(1), 'the cleaned line').toEqual([`${PREFIX} FATAL:  bad ?[2J?????? end`]);
  });
  it('at most the last 20 server lines are printed', () => {
    const many = Array.from({ length: 45 }, (_, i) => `${PREFIX} LOG:  line ${i + 1}`);
    const r = wait(many.join('\n') + '\n');
    expect(r.err.slice(1), 'lines 26 to 45').toEqual(many.slice(25));
  });
  it('a log that is not there prints the one line and still returns 1', () => {
    const r = wait(null);
    expect(r.code, 'return code').toBe(1);
    expect(r.err.filter((l) => !/No such file/.test(l)), 'its own line only').toEqual(['restore.sh: the scratch Postgres did not become ready']);
  });
});
