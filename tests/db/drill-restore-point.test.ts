// POLY-190 C1 (ruling §1, seceng S1 to S3): DR4's restore point, at the function level. `restore_point <container> <T> <why>` (restore-lib.sh) writes
// the whole DR4 line through the caller's `res`. Its one statement starts `/* DR4R */` and names pg_catalog.pg_last_xact_replay_timestamp() and
// pg_catalog.pg_last_wal_replay_lsn(); a `docker` shim rewrites those two calls to literals and runs the statement on this harness's stock Postgres,
// so the comparison itself runs for real and no restore is needed. Expected texts are the ruling's "Result texts, exact".
// The full-drill cases (a) to (e) are in tests/infra/backup/drill-dr4.test.ts. Titles end [red if: <fault>].
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROOT, server, sh } from './helpers/pg';

const T = '2026-12-16T12:00:00Z';
const SEG = '000000010000000000000002'; // the newest listed segment in these cases
const LSN_IN = '0/2800000'; // inside segment 2
const LSN_EARLY = '0/1800000'; // inside segment 1: replay stopped before the newest listed
const PASS_HEAD = `the base recovered through the WAL and promoted; the newest WAL chosen (${SEG}) is the newest listed`;
const PART3 = (r: string, m: number, w = 10, why = 'drill start') => `it replayed to ${r}, ${m} min before ${T} (${why}), beyond the ${w}-minute limit: recent WAL is missing, or the box committed nothing (heartbeat stopped)`;
const PART4 = (r: string, m: number, why = 'drill start') => `it replayed to ${r}, ${m} min after ${T} (${why})`;
const PART5 = 'it replayed no transaction, so the restore point cannot be read';
const PART6 = 'the restore point could not be read';
const PART7 = 'the archive timeout could not be read from infra/postgres/postgresql.prod.conf';

let dir: string;
let shim: string;
const realDocker = sh('bash', ['-c', 'command -v docker']).out.trim();
const CONF = readFileSync(join(ROOT, 'infra', 'postgres', 'postgresql.prod.conf'), 'utf8');

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'poly190-dr4-'));
  shim = join(dir, 'shim');
  mkdirSync(shim);
  // QA_MODE: run (rewrite the two calls and run), error (a psql error, exit 2), garbage (an answer that is not the statement's shape)
  writeFileSync(join(shim, 'docker'), `#!/bin/bash
args=()
hit=0
for a in "$@"; do
  if [[ $a == *'/* DR4R */'* ]]; then
    hit=1
    a=\${a//'pg_catalog.pg_last_xact_replay_timestamp()'/$QA_R}
    a=\${a//'pg_catalog.pg_last_wal_replay_lsn()'/$QA_LSN}
  fi
  args+=("$a")
done
if [ "$hit" = 1 ]; then
  echo fired >> "$QA_FIRED"
  case "$QA_MODE" in
    error) echo 'psql: simulated failure' >&2; exit 2 ;;
    garbage) echo 'not|a|restore|point'; exit 0 ;;
  esac
fi
exec "$QA_DOCKER" "\${args[@]}"
`, { mode: 0o755 });
});
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

/** An infra tree whose backup/ is the checkout's and whose postgresql.prod.conf carries `conf` (default: the checkout's). */
function here(conf = CONF): string {
  const h = mkdtempSync(join(dir, 'here-'));
  symlinkSync(join(ROOT, 'infra', 'backup'), join(h, 'backup'));
  mkdirSync(join(h, 'postgres'));
  writeFileSync(join(h, 'postgres', 'postgresql.prod.conf'), conf);
  return h;
}
const withTimeout = (line: string | null) => CONF.replace(/^archive_timeout = .*\n/m, line === null ? '' : `${line}\n`);

type Run = { kind?: string; text: string; lines: string[]; fired: boolean; code: number; err: string };
function restorePoint(o: { r?: string; lsn?: string; mode?: 'run' | 'error' | 'garbage'; t?: string; why?: string; chosen?: string; listed?: string; conf?: string; container?: string }): Run {
  const fired = join(dir, `fired-${Math.random().toString(36).slice(2)}`);
  const h = here(o.conf);
  const c = o.container ?? server().container!;
  const script = `HERE='${h}'; . "$HERE/backup/restore-lib.sh"; set +e; res() { printf '%s %s %s\\n' "$1" "$2" "$3"; }; NEWEST_WAL='${o.chosen ?? SEG}'; LISTED_WAL='${o.listed ?? SEG}'; restore_point '${c}' '${o.t ?? T}' '${o.why ?? 'drill start'}'`;
  // sh() takes no environment, so the shim's knobs travel through env(1); none of them is a name restore_point may read (S3)
  const out = sh('env', [`PATH=${shim}:${process.env.PATH}`, `QA_DOCKER=${realDocker}`, `QA_FIRED=${fired}`, `QA_MODE=${o.mode ?? 'run'}`,
    `QA_R=${o.r ?? 'NULL::timestamptz'}`, `QA_LSN=${o.lsn === undefined ? `'${LSN_IN}'::pg_lsn` : o.lsn}`, 'bash', '-c', script]);
  const lines = out.out.split('\n').filter((l) => /^(PASS|FAIL|SKIP) DR4 /.test(l));
  const m = /^(PASS|FAIL|SKIP) DR4 (.*)$/m.exec(out.out);
  return { kind: m?.[1], text: m?.[2] ?? '', lines, fired: existsSync(fired), code: out.code, err: out.err };
}
const at = (iso: string) => `timestamptz '${iso}'`;
const shown = (x: Run) => ({ kind: x.kind, text: x.text, lines: x.lines.length, err: x.kind ? '' : x.err.slice(-400) });

describe('DR4 restore point: the edges (W = archive_timeout 300 s + 5 min = 10 min)', () => {
  it('R exactly W before T passes: "10 min before"  [red if: the lower edge is exclusive, or restore_point is missing]', () => {
    const x = restorePoint({ r: at('2026-12-16T11:50:00Z') });
    expect(x.fired, 'the shim saw the /* DR4R */ statement').toBe(true);
    expect(shown(x)).toEqual({ kind: 'PASS', text: `${PASS_HEAD}; it replayed to 2026-12-16T11:50:00Z (10 min before ${T}, drill start; limit 10 min)`, lines: 1, err: '' });
  });
  it('R W + 1 s before T fails part 3, minutes rounded up: "11 min before"  [red if: part 3 is removed or the edge is wide]', () => {
    expect(shown(restorePoint({ r: at('2026-12-16T11:49:59Z') }))).toEqual({ kind: 'FAIL', text: PART3('2026-12-16T11:49:59Z', 11), lines: 1, err: '' });
  });
  it('the minutes come from the untruncated difference: R = T - W + 0.5 s passes as 9 min (truncating R first would read 10)  [red if: R is truncated before the difference]', () => {
    const x = restorePoint({ r: at('2026-12-16T11:50:00.5Z') });
    expect(shown(x)).toEqual({ kind: 'PASS', text: `${PASS_HEAD}; it replayed to 2026-12-16T11:50:00Z (9 min before ${T}, drill start; limit 10 min)`, lines: 1, err: '' });
  });
  it('R = T - W - 0.5 s fails (full timestamps, not seconds)  [red if: R is rounded up to the second before the comparison]', () => {
    expect(restorePoint({ r: at('2026-12-16T11:49:59.5Z') }).kind).toBe('FAIL');
  });
  it('R exactly 5 min after T passes: "5 min after"; R exactly T prints "0 min after"  [red if: the upper edge is exclusive]', () => {
    expect(shown(restorePoint({ r: at('2026-12-16T12:05:00Z') }))).toEqual({ kind: 'PASS', text: `${PASS_HEAD}; it replayed to 2026-12-16T12:05:00Z (5 min after ${T}, drill start; limit 10 min)`, lines: 1, err: '' });
    expect(restorePoint({ r: at(T) }).text).toBe(`${PASS_HEAD}; it replayed to ${T} (0 min after ${T}, drill start; limit 10 min)`);
  });
  it('R 5 min + 1 s after T fails part 4: "6 min after"  [red if: the upper edge is missing]', () => {
    expect(shown(restorePoint({ r: at('2026-12-16T12:05:01Z') }))).toEqual({ kind: 'FAIL', text: PART4('2026-12-16T12:05:01Z', 6), lines: 1, err: '' });
  });
  it('--before names itself in the text  [red if: <why> is dropped]', () => {
    expect(restorePoint({ r: at('2026-12-16T11:58:00Z'), why: '--before' }).text).toBe(`${PASS_HEAD}; it replayed to 2026-12-16T11:58:00Z (2 min before ${T}, --before; limit 10 min)`);
  });
  it('R NULL (no transaction replayed) fails part 5  [red if: a NULL reads as a pass or as part 3]', () => {
    expect(shown(restorePoint({ r: 'NULL::timestamptz' }))).toEqual({ kind: 'FAIL', text: PART5, lines: 1, err: '' });
  });
  it('the statement errors, or answers in a shape it does not have: part 6, never a pass  [red if: an unreadable restore point passes]', () => {
    expect(shown(restorePoint({ r: at('2026-12-16T11:58:00Z'), mode: 'error' }))).toEqual({ kind: 'FAIL', text: PART6, lines: 1, err: '' });
    expect(shown(restorePoint({ r: at('2026-12-16T11:58:00Z'), mode: 'garbage' }))).toEqual({ kind: 'FAIL', text: PART6, lines: 1, err: '' });
  });
});

describe('DR4 where replay ended (seceng S1, part 8) and the chosen segment (part 2)', () => {
  it('replay stopped in segment 1 while segment 2 is the newest listed: part 8, even with R inside the window  [red if: part 8 is removed (a WAL gap in the last W minutes passes)]', () => {
    const x = restorePoint({ r: at('2026-12-16T11:58:00Z'), lsn: `'${LSN_EARLY}'::pg_lsn` });
    expect(x.kind).toBe('FAIL');
    expect(x.text).toMatch(new RegExp(`^it stopped replaying in [0-9A-F]{8}0000000000000001, before the newest listed \\(${SEG}\\): WAL is missing from the set$`));
  });
  it('a closing switch record on the boundary (LSN 0/3000000) names segment 2, the one it ends: passes  [red if: the boundary LSN is mapped to the next segment]', () => {
    expect(restorePoint({ r: at('2026-12-16T11:58:00Z'), lsn: `'0/3000000'::pg_lsn` }).kind).toBe('PASS');
  });
  it('the timeline is left out: replay on timeline 2 of segment 2 matches listed 000000010000000000000002  [red if: the comparison takes all 24 digits]', () => {
    // pg_walfile_name uses the server's current timeline (1 on this stock server); the listed name carries another timeline
    expect(restorePoint({ r: at('2026-12-16T11:58:00Z'), listed: '000000020000000000000002', chosen: '000000020000000000000002' }).kind).toBe('PASS');
  });
  it('an unreadable LSN gives part 6  [red if: a NULL LSN passes the S1 check]', () => {
    expect(restorePoint({ r: at('2026-12-16T11:58:00Z'), lsn: 'NULL::pg_lsn' }).text).toBe(PART6);
  });
  it('the newest chosen is not the newest listed: part 2  [red if: part 2 is lost from the DR4 line]', () => {
    const x = restorePoint({ r: at('2026-12-16T11:58:00Z'), chosen: '000000010000000000000001' });
    expect(x.kind).toBe('FAIL');
    expect(x.text.split('; ')[0]).toBe(`the newest WAL chosen (000000010000000000000001) is not the newest listed (${SEG})`);
  });
  it('no base container: part 1 alone  [red if: a missing base reads as anything but "did not recover"]', () => {
    expect(shown(restorePoint({ r: at('2026-12-16T11:58:00Z'), container: '' }))).toEqual({ kind: 'FAIL', text: 'the base did not recover through the WAL', lines: 1, err: '' });
  });
});

describe('DR4 the archive timeout (seceng S2, part 7): ^archive_timeout = ([0-9]+)$ exactly once, 60..600 s', () => {
  it('600 passes, with W = 15 min: R 15 min before T passes  [red if: W is not read from the file]', () => {
    expect(restorePoint({ r: at('2026-12-16T11:45:00Z'), conf: withTimeout('archive_timeout = 600') }).text).toBe(`${PASS_HEAD}; it replayed to 2026-12-16T11:45:00Z (15 min before ${T}, drill start; limit 15 min)`);
  });
  it('60 passes, with W = 6 min  [red if: the lower bound excludes 60]', () => {
    expect(restorePoint({ r: at('2026-12-16T11:54:00Z'), conf: withTimeout('archive_timeout = 60') }).text).toBe(`${PASS_HEAD}; it replayed to 2026-12-16T11:54:00Z (6 min before ${T}, drill start; limit 6 min)`);
  });
  it.each([
    ['601', 'archive_timeout = 601'], ['0', 'archive_timeout = 0'], ['59', 'archive_timeout = 59'], ['5min (a unit)', 'archive_timeout = 5min'],
    ['86400', 'archive_timeout = 86400'], ['no line', null], ['two lines', 'archive_timeout = 300\narchive_timeout = 300'], ['a comment after', 'archive_timeout = 300 # s'],
  ])('%s: part 7, never a pass  [red if: the ceiling or the exact-once parse is missing (S2)]', (_, line) => {
    const x = restorePoint({ r: at('2026-12-16T11:58:00Z'), conf: withTimeout(line) });
    expect(x.kind).toBe('FAIL');
    expect(x.text.split('; ')).toContain(PART7);
  });
});

describe('seceng S3: R, T and W come from nowhere else', () => {
  /** The body of restore_point in restore-lib.sh, from its line to the closing brace at column 0. */
  const body = (): string => {
    const lib = readFileSync(join(ROOT, 'infra', 'backup', 'restore-lib.sh'), 'utf8');
    const m = /^restore_point\(\)\s*\{[\s\S]*?^\}/m.exec(lib);
    expect(m, 'restore_point is defined').not.toBeNull();
    return m![0];
  };
  it('restore_point reads no POLY_* or DRILL_* variable and no other file than postgresql.prod.conf  [red if: an environment knob can move R, T or W]', () => {
    const b = body();
    expect(b.match(/\$\{?(POLY_|DRILL_)[A-Z_]*/g) ?? []).toEqual([]);
    expect([...b.matchAll(/\$HERE\/[^\s"']+/g)].map((x) => x[0])).toEqual(['$HERE/postgres/postgresql.prod.conf']);
  });
  // Ruling §1 case (b) at the function level (lead, accepted): DR4 holds on a ledger with no entries because it reads no ledger table at all.
  const LEDGER = /\b(journal_entry|journal_line|ledger_account|entity_journal_counter|journal_chain|journal_entry_original)\b/g;
  it('(b) restore_point reads no ledger table, so an empty ledger with a heartbeat passes DR4  [red if: DR4 reads a ledger table]', () => {
    expect(body().match(LEDGER) ?? []).toEqual([]);
  });
  it('(b) the check above is red on a copy of restore_point that reads public.journal_entry  [red if: the check reads a stale copy]', () => {
    const planted = body().replace('/* DR4R */ select', '/* DR4R */ select (select max(created_at) from public.journal_entry), ');
    expect(planted).not.toBe(body());
    expect(planted.match(LEDGER)).toEqual(['journal_entry']);
  });
  it('the statement carries the /* DR4R */ tag and reads replay time and position from the server  [red if: R is read from an object name or an upload time]', () => {
    const b = body();
    expect(b).toContain('/* DR4R */');
    expect(b).toContain('pg_catalog.pg_last_xact_replay_timestamp()');
    expect(b).toContain('pg_catalog.pg_last_wal_replay_lsn()');
  });
  it('a --before with a quote is refused at usage, exit 2, before anything is read  [red if: the regex check is loosened]', () => {
    const d = mkdtempSync(join(dir, 'usage-'));
    for (const f of ['id', 'cred', 'box']) { writeFileSync(join(d, f), 'x\n'); chmodSync(join(d, f), 0o600); }
    const r = sh('bash', [join(ROOT, 'infra', 'drill.sh'), '--identity', join(d, 'id'), '--read-credential', join(d, 'cred'), '--bucket', 'qa-bucket-190', '--box-credential', join(d, 'box'), '--before', "2026-12-16T12:00:00Z'"]);
    expect([r.code, r.err]).toEqual([2, expect.stringContaining('--before must be YYYY-MM-DDTHH:MM:SSZ')]);
  });
});
