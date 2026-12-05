// POLY-107e (security-conditions R15, R15a): the drill's ledger check (`ledger_check` in infra/backup/restore-lib.sh) against PLANTED COPIES of the stack's seeded source
// database, in the stack's own Postgres: no restore, seconds a case. Each fault is planted by the superuser naming each trigger it disables (`DISABLE TRIGGER USER` on the
// table, then `ENABLE ALWAYS TRIGGER <name>` again unless the mode is the fault), as R15 says. What the dump and the base backup CARRY is proven by the real drill runs
// (drill.test.ts: the happy run and the source-side fault).
//
// Every text and id below is R15/R15a's own; where the ruling gives no wording (L3, L4) a case asserts the ruling's words (gap, counter in step, no counter row, tombstoned;
// the trigger name, the mode letter or `absent`), never devops' sentence. Per-sub-check mutants: one sub-check removed from a copy of restore-lib.sh must remove exactly
// its own part from one line that carries every failing sub-check, and leave the others as they were.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { laptop, type Laptop } from './laptop.ts';
import { attach, pgContainer, sh, type Stack } from './stack.ts';

let s: Stack, lap: Laptop;
let setupError: string | null = null;
let NEWEST = ''; // the seeded newest entry, as the result line prints it
let TB = ''; // a T inside the window of the seeded newest entry: one minute after it
const DBS: string[] = [];
const pg = (db: string, sql: string) => s.superSql(sql, db);

const TRIGGERS: Record<string, string[]> = {
  journal_entry: ['journal_entry_05_refuse', 'journal_entry_90_append_only', 'journal_entry_91_no_truncate', 'journal_entry_10_stamp', 'journal_entry_20_lines', 'journal_entry_30_mirror'],
  journal_line: ['journal_line_05_refuse', 'journal_line_90_append_only', 'journal_line_91_no_truncate', 'journal_line_10_open_entry', 'journal_line_20_balanced'],
  entity_journal_counter: ['entity_journal_counter_05_refuse', 'entity_journal_counter_90_append_only', 'entity_journal_counter_91_no_truncate'],
};
const A = `(select id from public.entity where name = 'seed-A')`;
const B = `(select id from public.entity where name = 'seed-B')`;
const entry = (e: string, n: number) => `(select id from public.journal_entry where entity_id = ${e} and journal_number = ${n})`;

/** a copy of the seeded source, `sql` run on it with the named tables' triggers off and put back to ENABLE ALWAYS afterwards */
function copy(name: string, tables: string[], sql: string, after = ''): string {
  const db = `lc_${name.toLowerCase()}`;
  pg('postgres', `CREATE DATABASE ${db} TEMPLATE lc_base`); DBS.push(db);
  const off = tables.map((t) => `ALTER TABLE public.${t} DISABLE TRIGGER USER`).join('; ');
  const on = tables.map((t) => `ALTER TABLE public.${t} ENABLE ALWAYS TRIGGER ${TRIGGERS[t]!.join(', ENABLE ALWAYS TRIGGER ')}`).join('; ');
  if (sql) pg(db, `BEGIN; ${off}; ${sql}; ${on}; COMMIT`);
  if (after) pg(db, after);
  return db;
}
function check(db: string, inst: 'dump' | 'base', T: string, o: { why?: string; infra?: string } = {}) {
  const script = `HERE='${o.infra ?? lap.infra}'; . "$HERE/backup/restore-lib.sh"; res() { printf '%s %s %s\\n' "$1" "$2" "$3"; }; LEDGER_DB=${db} ledger_check ${inst} ${pgContainer()} '${T}'${o.why ? ` '${o.why}'` : ''}`;
  const r = sh('bash', ['-c', script]);
  const m = /^(PASS|FAIL|SKIP) DR9 (.*)$/m.exec(r.out);
  const text = m?.[2] ?? '';
  const parts = text.replace(/^[a-z]+: /, '').replace(/; newest entry [^;]*$/, '').split('; ');
  return { code: r.code, kind: m?.[1], text, out: r.out, err: r.err, labels: m?.[1] === 'FAIL' ? parts.flatMap((p) => /^(L\d)\b/.exec(p)?.[1] ?? []) : [] };
}
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

beforeAll(() => {
  try {
    s = attach(); lap = laptop(s);
    pg('postgres', 'CREATE DATABASE lc_base'); DBS.push('lc_base');
    const r = sh('bash', ['-c', `docker exec ${pgContainer()} pg_dump -U postgres polycarpic | docker exec -i ${pgContainer()} psql -U postgres -X -q -v ON_ERROR_STOP=1 -d lc_base`]);
    if (r.code !== 0) throw new Error(`copy of the seeded source: ${r.err.slice(-300)}`);
    NEWEST = pg('lc_base', `select to_char(max(created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.journal_entry`);
    TB = pg('lc_base', `select to_char((max(created_at) + interval '1 minute') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') from public.journal_entry`);
  } catch (e) { setupError = String((e as Error).message); }
});
afterAll(() => {
  if (s) for (const db of DBS.reverse()) { try { pg('postgres', `DROP DATABASE IF EXISTS ${db}`); } catch { /* the stack is torn down by the globalTeardown */ } }
  if (lap) lap.cleanup();
});
const need = () => { if (setupError) throw new Error(setupError); };

describe('ledger_check on the seeded ledger (R15 PASS text, R15a window)', () => {
  it('the seeded source passes on the base: counts, 20 triggers armed, newest entry with its minutes before T', () => {
    need();
    const r = check('lc_base', 'base', TB);
    expect(r.kind, r.out + r.err).toBe('PASS');
    expect(r.text).toMatch(/^base: 2 entities, 7 entries, 16 lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, 20 ledger triggers armed; newest entry \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \(1 min before \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ, drill start\)$/);
  });
  it('the same database on the dump instance passes and states the newest entry, with no window', () => {
    need();
    const r = check('lc_base', 'dump', TB);
    expect(r.kind, r.out + r.err).toBe('PASS');
    expect(r.text).toMatch(/^dump: 2 entities, 7 entries, 16 lines; .*20 ledger triggers armed; newest entry \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });
});

describe('each planted fault: the one failing sub-check, named, with its count (R15)', () => {
  const faults: Array<{ name: string; tables: string[]; sql: string; labels: string[]; text: string[] }> = [
    { name: 'oneline', tables: ['journal_line'], sql: `DELETE FROM public.journal_line WHERE entry_id = ${entry(B, 1)} AND line_no = 2`, labels: ['L1', 'L2'], text: ['L1 1 entries do not balance or have fewer than two lines', 'L2 1 entities have a non-zero trial balance'] },
    { name: 'amount', tables: ['journal_line'], sql: `UPDATE public.journal_line SET base_amount = base_amount + 0.0001 WHERE entry_id = ${entry(A, 1)} AND line_no = 1`, labels: ['L1', 'L2'], text: ['L1 1 entries do not balance or have fewer than two lines', 'L2 1 entities have a non-zero trial balance'] },
    { name: 'gap', tables: ['journal_line', 'journal_entry'], sql: `DELETE FROM public.journal_line WHERE entry_id = ${entry(A, 2)}; DELETE FROM public.journal_entry WHERE id = ${entry(A, 2)}`, labels: ['L3'], text: ['L3 numbers are not 1..n without a gap in 1 entities'] },
    { name: 'behind', tables: ['entity_journal_counter'], sql: `UPDATE public.entity_journal_counter SET last_number = last_number - 1 WHERE entity_id = ${A}`, labels: ['L3'], text: ['L3 the counter is not in step with the newest number in 1 entities'] },
    { name: 'nocounter', tables: ['entity_journal_counter'], sql: `DELETE FROM public.entity_journal_counter WHERE entity_id = ${B}`, labels: ['L3'], text: ['L3 1 live entities have no counter row'] },
    { name: 'tombstone', tables: ['entity_journal_counter'], sql: `INSERT INTO public.entity_journal_counter (entity_id, last_number) SELECT id, 0 FROM public.entity WHERE purged_at IS NOT NULL`, labels: ['L3'], text: ['L3 1 tombstoned entities hold a counter row or journal rows'] },
  ];
  for (const f of faults) {
    it(`${f.name}: FAIL DR9 on the base, sub-checks ${f.labels.join(' and ')}, and nothing else`, () => {
      need();
      const db = copy(f.name, f.tables, f.sql);
      const r = check(db, 'base', TB);
      expect({ kind: r.kind, labels: r.labels, text: r.text }).toMatchObject({ kind: 'FAIL', labels: f.labels });
      expect(r.text).toBe(`base: ${f.text.join('; ')}; newest entry ${NEWEST}`); // the full text (R15 result texts, exact), every failing sub-check its own part, the newest entry always stated
      expect(check(db, 'dump', TB).text).toBe(`dump: ${f.text.join('; ')}; newest entry ${NEWEST}`); // L1 to L4 run on the dump as well
    });
  }
  const modes: Array<{ name: string; table: string; trigger: string; sql: string; mode: string }> = [
    { name: 'modeD', table: 'journal_entry', trigger: 'journal_entry_90_append_only', sql: 'ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_90_append_only', mode: 'D' },
    { name: 'modeO', table: 'journal_entry', trigger: 'journal_entry_30_mirror', sql: 'ALTER TABLE public.journal_entry ENABLE TRIGGER journal_entry_30_mirror', mode: 'O' },
    { name: 'modeR', table: 'journal_line', trigger: 'journal_line_10_open_entry', sql: 'ALTER TABLE public.journal_line ENABLE REPLICA TRIGGER journal_line_10_open_entry', mode: 'R' },
    { name: 'dropped', table: 'journal_line', trigger: 'journal_line_20_balanced', sql: 'DROP TRIGGER journal_line_20_balanced ON public.journal_line', mode: 'absent' },
  ];
  for (const m of modes) {
    it(`${m.trigger} ${m.mode === 'absent' ? 'dropped' : `in mode ${m.mode}`}: FAIL DR9 L4 on both instances, naming it with the mode found`, () => {
      need();
      const db = copy(m.name, [], '', m.sql);
      for (const inst of ['base', 'dump'] as const) {
        const r = check(db, inst, TB);
        expect({ inst, kind: r.kind, labels: r.labels }).toEqual({ inst, kind: 'FAIL', labels: ['L4'] });
        expect(r.text).toBe(`${inst}: L4 a ledger trigger is missing or not ENABLE ALWAYS: ${m.table}.${m.trigger} (mode ${m.mode}); newest entry ${NEWEST}`); // only the changed trigger is named
      }
    });
  }
  // POLY-108 (security-conditions S3.4): the parent lock and the seed trigger are in L4; one row per trigger and mode, then both at once. Each row first proves the fault fired in the copy.
  const PL = { table: 'ledger_account', trigger: 'ledger_account_40_parent_lock' };
  const SC = { table: 'entity', trigger: 'entity_91_seed_chart' };
  const plant = (t: { table: string; trigger: string }, mode: 'O' | 'absent' | 'D') =>
    mode === 'absent' ? `DROP TRIGGER ${t.trigger} ON public.${t.table}` : mode === 'D' ? `ALTER TABLE public.${t.table} DISABLE TRIGGER ${t.trigger}` : `ALTER TABLE public.${t.table} ENABLE TRIGGER ${t.trigger}`;
  const modeIn = (db: string, t: { table: string; trigger: string }) => pg(db, `select coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.${t.table}'::regclass and tgname = '${t.trigger}' and not tgisinternal), 'absent')`);
  const L4 = 'L4 a ledger trigger is missing or not ENABLE ALWAYS: ';
  const newRows: Array<{ name: string; plant: Array<[{ table: string; trigger: string }, 'O' | 'absent' | 'D']>; text: string }> = [];
  for (const [key, t] of [['parentlock', PL], ['seedchart', SC]] as const) {
    for (const mode of ['O', 'absent', 'D'] as const) newRows.push({ name: `${key}_${mode}`, plant: [[t, mode]], text: `${L4}${t.table}.${t.trigger} (mode ${mode})` });
  }
  newRows.push({ name: 'both_O', plant: [[PL, 'O'], [SC, 'O']], text: `${L4}${PL.table}.${PL.trigger} (mode O), ${SC.table}.${SC.trigger} (mode O)` });
  for (const r0 of newRows) {
    it(`${r0.name}: FAIL DR9 L4 on both instances, naming ${r0.plant.map(([t]) => t.trigger).join(' and ')} with the mode found`, () => {
      need();
      const db = copy(r0.name, [], '', r0.plant.map(([t, m]) => plant(t, m)).join('; '));
      for (const [t, m] of r0.plant) expect(modeIn(db, t), `the fault fired on ${t.trigger}`).toBe(m); // the fault is in the copy before the drill reads it
      for (const inst of ['base', 'dump'] as const) {
        const r = check(db, inst, TB);
        expect({ inst, kind: r.kind, labels: r.labels }).toEqual({ inst, kind: 'FAIL', labels: ['L4'] });
        expect(r.text).toBe(`${inst}: ${r0.text}; newest entry ${NEWEST}`);
      }
    });
  }
  it('a ledger table missing: FAIL DR9 L0 alone, naming the table: the restored database has no <table>, so there is nothing to check', () => {
    need();
    const db = copy('l0', [], '', 'DROP TABLE public.entity_journal_counter CASCADE');
    const r = check(db, 'base', TB);
    expect(r.kind).toBe('FAIL');
    expect(r.text).toBe('base: the restored database has no public.entity_journal_counter, so there is nothing to check');
  });
});

describe('L5, the newest entry within 20 minutes of T on the base only (R15a)', () => {
  const T = '2030-01-01T12:00:00Z';
  const at = (name: string, delta: string) => copy(name, ['journal_entry'], `UPDATE public.journal_entry SET created_at = timestamptz '${T}' + interval '${delta}'`);
  it('case 1: 19 minutes before T passes, with "(19 min before T)" in the text', () => {
    need();
    const r = check(at('l5in', '-19 minutes'), 'base', T, { why: '--before' });
    expect(r.kind, r.text).toBe('PASS');
    expect(r.text).toMatch(/newest entry 2030-01-01T11:41:00Z \(19 min before 2030-01-01T12:00:00Z, --before\)$/);
  });
  it('case 1b: 4 minutes after T passes (the clock-skew allowance)', () => {
    need();
    expect(check(at('l5skew', '4 minutes'), 'base', T).text).toMatch(/\(4 min after 2030-01-01T12:00:00Z, drill start\)$/);
  });
  // R15 6a: both edges inclusive, compared on the full timestamps; a PASS prints the minutes rounded down, a FAIL rounded up
  const EDGES: Array<[string, string, string, RegExp]> = [
    ['20min', '-20 minutes', 'PASS', /\(20 min before 2030-01-01T12:00:00Z, drill start\)$/],
    ['20min1s', '-20 minutes -1 second', 'FAIL', /L5 newest entry 2030-01-01T11:39:59Z is 21 min before 2030-01-01T12:00:00Z \(drill start\), beyond the 20-minute window/],
    ['at0', '0 minutes', 'PASS', /\(0 min after 2030-01-01T12:00:00Z, drill start\)$/],
    ['5min', '5 minutes', 'PASS', /\(5 min after 2030-01-01T12:00:00Z, drill start\)$/],
    ['5min1s', '5 minutes 1 second', 'FAIL', /L5 newest entry 2030-01-01T12:05:01Z is 6 min after 2030-01-01T12:00:00Z \(drill start\)/],
  ];
  for (const [n, delta, kind, re] of EDGES) {
    it(`edge ${delta}: ${kind}`, () => {
      need();
      const r = check(at(`edge${n}`, delta), 'base', T);
      expect({ kind: r.kind, text: r.text }).toMatchObject({ kind });
      expect(r.text).toMatch(re);
    });
  }
  it('case 2: 21 minutes before T fails L5 alone, naming the entry time, the minutes, T and its name, and the 20-minute window', () => {
    need();
    const db = at('l5old', '-21 minutes');
    const r = check(db, 'base', T, { why: '--before' });
    expect({ kind: r.kind, labels: r.labels }).toEqual({ kind: 'FAIL', labels: ['L5'] });
    expect(r.text).toMatch(/^base: L5 newest entry 2030-01-01T11:39:00Z is 21 min before 2030-01-01T12:00:00Z \(--before\), beyond the 20-minute window; newest entry 2030-01-01T11:39:00Z$/);
    expect(check(db, 'base', T).text).toMatch(/\(drill start\), beyond the 20-minute window/); // the default name of T
  });
  it('case 2b: 10 minutes after T fails L5 alone: "is 10 min after"', () => {
    need();
    const r = check(at('l5future', '10 minutes'), 'base', T);
    expect({ kind: r.kind, labels: r.labels }).toEqual({ kind: 'FAIL', labels: ['L5'] });
    expect(r.text).toMatch(/L5 newest entry 2030-01-01T12:10:00Z is 10 min after 2030-01-01T12:00:00Z \(drill start\); newest entry 2030-01-01T12:10:00Z$/);
  });
  it('case 3: accounts and counters but no entries: FAIL L5 alone, "no journal entries ... (newest entry none)"', () => {
    need();
    const db = copy('l5none', ['journal_line', 'journal_entry', 'entity_journal_counter'], 'DELETE FROM public.journal_line; DELETE FROM public.journal_entry; UPDATE public.entity_journal_counter SET last_number = 0');
    const r = check(db, 'base', T);
    expect({ kind: r.kind, labels: r.labels }).toEqual({ kind: 'FAIL', labels: ['L5'] });
    expect(r.text).toBe('base: L5 no journal entries, so the 20-minute window cannot be checked (newest entry none); newest entry none');
  });
  it('the dump instance is a nightly snapshot: the same 21-minute-old ledger PASSES there, stating the newest entry time and no window', () => {
    need();
    const r = check('lc_l5old', 'dump', T);
    expect(r.kind, r.text).toBe('PASS');
    expect(r.text).toMatch(/newest entry 2030-01-01T11:39:00Z$/);
  });
  it('the dump instance with no entries still passes L5 (the empty ledger fails on the base only)', () => {
    need();
    const r = check('lc_l5none', 'dump', T);
    expect(r.kind, r.text).toBe('PASS');
    expect(r.text).toMatch(/0 entries, 0 lines; .*newest entry none$/);
  });
});

describe('every failing sub-check in ONE line, and each sub-check removed on its own (R15; the lead: each fault independently necessary)', () => {
  const T = '2030-01-01T12:00:00Z';
  let db = '';
  const labelsOf = (infra?: string) => check(db, 'base', T, { infra });
  beforeAll(() => {
    if (setupError) return;
    db = copy('all', ['journal_line', 'entity_journal_counter', 'journal_entry'], [
      `DELETE FROM public.journal_line WHERE entry_id = ${entry(B, 1)} AND line_no = 2`,
      `UPDATE public.entity_journal_counter SET last_number = last_number - 1 WHERE entity_id = ${A}`,
      `UPDATE public.journal_entry SET created_at = timestamptz '${T}' - interval '21 minutes'`,
    ].join('; '), 'ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_90_append_only');
  });
  it('one DR9 line carries L1, L2, L3, L4 and L5, each with its count or name, never stopping at the first', () => {
    need();
    const r = labelsOf();
    expect({ kind: r.kind, labels: r.labels, lines: r.out.split('\n').filter((l) => /^(PASS|FAIL|SKIP) DR9 /.test(l)).length }).toEqual({ kind: 'FAIL', labels: ['L1', 'L2', 'L3', 'L4', 'L5'], lines: 1 });
    expect(r.text).toMatch(/L1 1 entries do not balance.*L2 1 entities.*L3.*not in step.*L4.*journal_entry_90_append_only[^,;]*\bD\b.*L5 newest entry 2030-01-01T11:39:00Z is 21 min before 2030-01-01T12:00:00Z \(drill start\), beyond the 20-minute window; newest entry 2030-01-01T11:39:00Z$/);
  });
  // a sub-check removed at the one place its parts are assembled into the line (the loop over L0 to L5), so every part of it goes: the L1 to L3 `chk` lines, L4's `part 4`, L5's three
  const REMOVE: Array<[string, RegExp]> = ['1', '2', '3', '4', '5'].map((n): [string, RegExp] => [`L${n}`, /if \[ -n "\$n" \]; then bad="\$\{bad:\+\$bad; \}\$n"; fi/]);
  for (const [id, re] of REMOVE) {
    it(`a ledger_check without ${id}: its part is gone and the other four stay (the fault is independently necessary)`, () => {
      need();
      const m = lap.mutantInfra('backup/restore-lib.sh', re, `if [ -n "$n" ] && [ "$t" != ${id.slice(1)} ]; then bad="\${bad:+$bad; }$n"; fi`);
      const r = labelsOf(m);
      expect({ kind: r.kind, labels: r.labels }).toEqual({ kind: 'FAIL', labels: ['L1', 'L2', 'L3', 'L4', 'L5'].filter((l) => l !== id) });
    });
  }
  it('L5 run on the dump instance only (the mutant `[ "$inst" = dump ]`): the 21-minute-old base is not caught', () => {
    need();
    const m = lap.mutantInfra('backup/restore-lib.sh', /if \[ "\$inst" = base \] && \[ "\$U5" = 0 \]; then/, 'if [ "$inst" = dump ] \&\& [ "$U5" = 0 ]; then');
    expect(labelsOf(m).labels).toEqual(['L1', 'L2', 'L3', 'L4']);
    expect(check('lc_l5old', 'base', T, { infra: m }).kind).toBe('PASS'); // ...so the back-dated case passes under the mutant and the case above is red
  });
});
