// POLY-315 (POLY-190 advice A7): on a failed start, scratch_wait prints the scratch server's last log lines. That is safe only while the print
// runs before any statement reaches the server: after pg_restore, COPY or the roles file, an ERROR line can carry a row value. (In the base path
// the data is in place before the start; what the server has logged by then is startup and replay, which carry no row value.) So the log is
// read in scratch_wait and nowhere else, scratch_wait is called only on the line after the server starts, and the print lets through neither a
// DETAIL, STATEMENT, CONTEXT or HINT line nor a byte outside printable ASCII. No container: scratch_wait runs with a `docker` that never
// becomes ready and a planted log.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..', '..');
const INFRA = join(ROOT, 'infra');
const SCANNED = ['infra', 'bin', 'scripts']; // where the restore and the drill live; skill scripts and git hooks are not scanned
const LOG = '/tmp/postgres.log';
const dir = mkdtempSync(join(tmpdir(), 'poly315-log-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function files(root: string): string[] {
  return readdirSync(root).flatMap((n) => { const p = join(root, n); return statSync(p).isDirectory() ? (n === 'node_modules' || n === 'dist' ? [] : files(p)) : [p]; });
}
/** every line of a file under the scanned folders that holds the needle; file is relative to the folder's parent for bin and scripts, to infra/ for infra */
function hits(needle: RegExp): { at: string; file: string; n: number; text: string }[] {
  return SCANNED.flatMap((d) => files(join(ROOT, d))).flatMap((f) => {
    const rel = f.startsWith(INFRA) ? relative(INFRA, f) : relative(ROOT, f);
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
  it('every line that names a file of the scratch server is one of the seven known ones', () => {
    // A read spelled another way (sed, a glob, a loop over $SCRATCHES) names no log but still names the server's folder: any new line that does
    // is refused until it is added here by hand. A read that names neither (cd /tmp, then a glob) is past this test and is the reviewer's.
    const KNOWN: [string, RegExp][] = [
      ['start: the server writes its log', /^scratch_postgres\(\) \{ docker exec -d "\$SC" sh -c 'exec postgres -D \/tmp\/pgdata -c listen_addresses= > \/tmp\/postgres\.log 2>&1'; \}$/],
      ['wait: the one read', /^docker exec "\$SC" cat \/tmp\/postgres\.log 2> \/dev\/null \| /],
      ['dump: initdb', /^docker exec "\$SC" initdb -D \/tmp\/pgdata /],
      ['base: the two folders', /^docker exec "\$SC" sh -c 'mkdir -m 0700 \/tmp\/pgdata \/tmp\/wal' /],
      ['base: unpack', /\| docker exec -i "\$SC" tar -xf - -C \/tmp\/pgdata /],
      ['base: a WAL segment written', /\| docker exec -i "\$SC" sh -c "cat > \/tmp\/wal\/\$seg" /],
      ['base: the recovery settings', /^docker exec "\$SC" sh -c "touch \/tmp\/pgdata\/recovery\.signal && echo /],
    ];
    // the needle is wide on purpose: the scratch is the only container whose /tmp these scripts touch, so a glob (`cat /tmp/*.log`) is a hit too
    const found = hits(/\/tmp\/(postgres|pgdata|wal)|pgdata\/log|docker (exec|cp)\b.*\/tmp\//);
    const unknown = found.filter((h) => !KNOWN.some(([, re]) => re.test(h.text.trim())));
    expect(unknown.map((h) => `${h.at}: ${h.text.trim()}`), 'a line that names the scratch server\'s files and is not a known one').toEqual([]);
    for (const [name, re] of KNOWN) expect(found.filter((h) => re.test(h.text.trim())).map((h) => h.file), `${name}: once, in the library`).toEqual(['backup/restore-lib.sh']);
  });
});

describe('scratch_wait is called straight after the server starts, before any statement', () => {
  const calls = hits(/\bscratch_wait\b/).filter((h) => !h.text.startsWith('scratch_wait() {') && !/(^|\s)#.*\bscratch_wait\b/.test(h.text));
  it('both restore paths call it', () => {
    expect(calls.map((h) => h.file), 'callers of scratch_wait').toEqual(['backup/restore-lib.sh', 'backup/restore-lib.sh']);
  });
  it.each(calls.map((h) => [h.at, h] as const))('%s follows scratch_postgres on the line before', (_at, h) => {
    expect(h.text.trim(), 'the call').toBe('scratch_wait || return 1');
    expect(lib[h.n - 1].trim(), `the line before ${h.at} starts the server`).toBe('scratch_postgres || return 1');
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
