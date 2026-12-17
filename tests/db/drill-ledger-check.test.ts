// POLY-190 C2, C3, C4 (ruling §5) at the function level: restore-lib.sh's `ledger_check <dump|base> <container>` sourced and run against a clone
// on this harness's stock Postgres (LEDGER_DB names the clone), so no restore is needed. A `docker` shim fails or filters ONE call, picked by its
// `/* <tag> */` (C4: never by query text). Expected texts are the ruling's and the lib's existing R15 texts. The full-drill cases are in
// tests/infra/backup. QA_DRILL_INFRA (tests only) points the run at another checkout's infra/ to show these red on a parent sha.
// Titles end [red if: <fault>].
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fedWorld } from './helpers/feeds';
import { postedImport } from './helpers/import-correct';
import { must, ROOT, server, sh } from './helpers/pg';
import { world } from './helpers/posting';
import { closeSql } from './helpers/sql';
import { connect, disconnect } from './helpers/web-api';

const INFRA = process.env.QA_DRILL_INFRA ?? join(ROOT, 'infra');
const MIGS = join(dirname(INFRA), 'packages', 'db', 'migrations');
const realDocker = sh('bash', ['-c', 'command -v docker']).out.trim();
let dir: string;
let shim: string;
let base: string; // a clone with two entities, each with posted entries
let empty: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'poly190-l-'));
  shim = join(dir, 'shim');
  mkdirSync(shim);
  // QA_TAG: the tag of the call to touch. QA_MODE fail: a psql error (exit 2, "simulated failure" on stderr); QA_MODE filter: the real answer
  // passed through QA_FILTER (a sed program).
  writeFileSync(join(shim, 'docker'), `#!/bin/bash
if [ -n "$QA_TAG" ] && [[ "$*" == *"/* $QA_TAG */"* ]]; then
  echo fired >> "$QA_FIRED"
  case "$QA_MODE" in
    fail) echo 'psql: simulated failure' >&2; exit 2 ;;
    filter) "$QA_DOCKER" "$@" | sed "$QA_FILTER"; exit 0 ;;
  esac
fi
exec "$QA_DOCKER" "$@"
`, { mode: 0o755 });
  base = cloneMigrated();
  connect(base);
  for (let i = 0; i < 2; i++) await postedImport(await fedWorld(base), 2); // a feed range over the rows' day, so the import posts
  // the copies below take `base` as a template, which needs no other session on it: the web-api pool and the sql helper's worker are closed
  disconnect();
  empty = cloneMigrated(); // ruling §1 case (b): entities, accounts and counters, no journal entry
  connect(empty);
  await world(empty);
  disconnect();
  await closeSql();
});
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

/** An infra tree: backup/ is INFRA's, and ../packages/db/migrations holds `files` names (default: all of the checkout's). */
function tree(files?: string[], plant?: [string, string]): string {
  const t = mkdtempSync(join(dir, 'tree-'));
  mkdirSync(join(t, 'infra'));
  if (!plant) symlinkSync(join(INFRA, 'backup'), join(t, 'infra', 'backup'));
  else {
    // a copy of backup/ whose restore-lib.sh has one text replaced: the named plant must change the source, or the case would test nothing
    const b = join(t, 'infra', 'backup');
    mkdirSync(b);
    for (const f of readdirSync(join(INFRA, 'backup'))) if (f !== 'restore-lib.sh') symlinkSync(join(INFRA, 'backup', f), join(b, f));
    const lib = readFileSync(join(INFRA, 'backup', 'restore-lib.sh'), 'utf8');
    if (!lib.includes(plant[0])) throw new Error(`plant text not in restore-lib.sh: ${plant[0]}`);
    writeFileSync(join(b, 'restore-lib.sh'), lib.replace(plant[0], plant[1]));
  }
  const m = join(t, 'packages', 'db', 'migrations');
  mkdirSync(m, { recursive: true });
  for (const f of files ?? readdirSync(MIGS).filter((x) => /^\d{4}_.*\.sql$/.test(x))) copyFileSync(join(MIGS, f), join(m, f));
  return join(t, 'infra');
}
let full: string;
const fullTree = () => (full ??= tree());

type Run = { kind?: string; text: string; lines: number; fired: boolean; err: string };
function check(db: string, o: { inst?: 'dump' | 'base'; tag?: string; mode?: 'fail' | 'filter'; filter?: string; here?: string } = {}): Run {
  const fired = join(dir, `fired-${Math.random().toString(36).slice(2)}`);
  const script = `HERE='${o.here ?? fullTree()}'; . "$HERE/backup/restore-lib.sh"; set +e; res() { printf '%s %s %s\\n' "$1" "$2" "$3"; }; LEDGER_DB='${db}' ledger_check ${o.inst ?? 'dump'} '${server().container}'`;
  const r = sh('env', [`PATH=${shim}:${process.env.PATH}`, `QA_DOCKER=${realDocker}`, `QA_FIRED=${fired}`, `QA_TAG=${o.tag ?? ''}`, `QA_MODE=${o.mode ?? ''}`, `QA_FILTER=${o.filter ?? ''}`, 'bash', '-c', script]);
  const all = r.out.split('\n').filter((l) => /^(PASS|FAIL|SKIP) DR9 /.test(l));
  const m = /^(PASS|FAIL|SKIP) DR9 (.*)$/m.exec(r.out);
  return { kind: m?.[1], text: m?.[2] ?? '', lines: all.length, fired: existsSync(fired), err: r.err };
}
const copy = () => {
  const db = `${base}_c${Math.random().toString(36).slice(2, 8)}`;
  must(`CREATE DATABASE "${db}" TEMPLATE "${base}"`, 'postgres');
  return db;
};
const NEWEST = /; newest entry \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/;
/** Tombstone `e` as the purge does (ledger-seed.ts's seed-T): purged_at set, then `extra` run as poly_purge, which the append-only triggers admit
 *  on a tombstone. Replica mode leaves the foreign keys out, so a plant may keep lines whose entries are gone. */
const tombstone = (db: string, e: string, extra = '') => must(`SET session_replication_role = replica;
  UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${e}';
  SET ROLE poly_purge; ${extra}`, db);
const entities = (db: string) => must(`SELECT entity_id FROM public.entity_journal_counter WHERE last_number > 0 ORDER BY entity_id`, db).rows.map((r) => r[0]!);

describe('control', () => {
  it('the clone as it is: one DR9 PASS line, every ledger trigger armed, no unlisted-trigger note, no tombstone note  [red if: the fixture is not a clean ledger]', () => {
    const r = check(base);
    expect({ kind: r.kind, lines: r.lines, err: r.kind === 'PASS' ? '' : r.err.slice(-300) }).toEqual({ kind: 'PASS', lines: 1, err: '' });
    expect(r.text).toMatch(/^dump: \d+ entities, \d+ entries, \d+ lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, (\d+) of \1 ledger triggers armed \(migrations: \d+\); newest entry \S+$/);
  });
});

describe('ruling §1 case (b) at the function level: a ledger with zero journal entries passes DR9', () => {
  it('a migrated clone with entities, accounts and counters but no entry: PASS on both instances, "0 entries, 0 lines", "newest entry none"  [red if: an empty ledger is a fault (L5 survives)]', async () => {
    const db = empty;
    expect(must(`SELECT count(*) FROM public.journal_entry`, db).rows[0]![0], 'a real ledger with no entries, not a mocked answer').toBe('0');
    for (const inst of ['dump', 'base'] as const) {
      const r = check(db, { inst });
      expect({ inst, kind: r.kind, text: r.kind === 'PASS' ? '' : r.text }).toEqual({ inst, kind: 'PASS', text: '' });
      expect(r.text).toMatch(/^[a-z]+: \d+ entities, 0 entries, 0 lines; .*; newest entry none$/);
    }
  });
});

describe('C2 (D3): a tombstone that still holds journal lines is a fault; its accounts are information', () => {
  it('a tombstoned entity whose entries are gone but whose lines remain: L3 "1 tombstoned entities hold a counter row or journal rows"  [red if: L3T does not read journal_line]', () => {
    const db = copy();
    const [e] = entities(db);
    tombstone(db, e!, `DELETE FROM public.entity_journal_counter WHERE entity_id = '${e}'; DELETE FROM public.journal_chain WHERE entity_id = '${e}'; DELETE FROM public.journal_entry WHERE entity_id = '${e}';`);
    expect(must(`SELECT count(*) FROM public.journal_line WHERE entity_id = '${e}'`, db).rows[0]![0], 'the plant left lines and no entry').not.toBe('0');
    const r = check(db);
    expect(r.kind).toBe('FAIL');
    expect(r.text).toMatch(/^dump: L3 1 tombstoned entities hold a counter row or journal rows; newest entry \S+; tombstoned entities hold \d+ accounts \(information\)$/);
  });
  it('a clean tombstone that keeps only its accounts: PASS, the line ending "; tombstoned entities hold <n> accounts (information)" with n its account count  [red if: accounts are a fault, or not reported]', () => {
    const db = copy();
    const [e] = entities(db);
    const n = must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`, db).rows[0]![0];
    tombstone(db, e!, `DELETE FROM public.journal_line WHERE entity_id = '${e}'; DELETE FROM public.journal_chain WHERE entity_id = '${e}'; DELETE FROM public.journal_entry WHERE entity_id = '${e}'; DELETE FROM public.entity_journal_counter WHERE entity_id = '${e}';`);
    const r = check(db);
    expect({ kind: r.kind, err: r.kind === 'PASS' ? '' : r.text }).toEqual({ kind: 'PASS', err: '' });
    expect(r.text).toMatch(new RegExp(`; newest entry \\S+; tombstoned entities hold ${n} accounts \\(information\\)$`));
  });
  it('the tombstone account count unreadable (L3A): "L3 could not be read", never a pass  [red if: an unreadable count is silent]', () => {
    const r = check(base, { tag: 'L3A', mode: 'fail' });
    expect(r.fired, 'the shim saw /* L3A */').toBe(true);
    expect({ kind: r.kind, text: r.text.replace(NEWEST, '; newest entry <ts>') }).toEqual({ kind: 'FAIL', text: 'dump: L3 could not be read; newest entry <ts>' });
  });
});

describe('C3 (D5): a trigger the list does not name, on a ledger table or ENABLE ALWAYS anywhere', () => {
  it('two planted (journal_line in mode O, an app table in mode A): one L4 part, sorted  [red if: the unlisted check is missing, or reads only one of the two scopes]', () => {
    const db = copy();
    must(`CREATE FUNCTION public.qa_noop() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
      CREATE TRIGGER qa_unlisted BEFORE INSERT ON public.journal_line FOR EACH ROW EXECUTE FUNCTION public.qa_noop();
      CREATE TRIGGER qa_always BEFORE INSERT ON app.tx_identity FOR EACH ROW EXECUTE FUNCTION public.qa_noop();
      ALTER TABLE app.tx_identity ENABLE ALWAYS TRIGGER qa_always;`, db);
    const r = check(db);
    expect(r.kind).toBe('FAIL');
    expect(r.text.replace(NEWEST, '; newest entry <ts>')).toBe('dump: L4 a trigger not on the list is on a ledger table: app.tx_identity.qa_always (mode A), journal_line.qa_unlisted (mode O); newest entry <ts>');
  });
  it('a non-ALWAYS trigger on a table outside the ledger set is not reported  [red if: the scope is every trigger]', () => {
    const db = copy();
    must(`CREATE FUNCTION public.qa_noop() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
      CREATE TRIGGER qa_elsewhere BEFORE INSERT ON public.entity FOR EACH ROW EXECUTE FUNCTION public.qa_noop();`, db);
    expect(check(db).kind).toBe('PASS');
  });
  it('the checkout holds one migration fewer than the instance: PASS, the check not run, "; unlisted-trigger check not run (migrations: <m> of <m-1>)"  [red if: an older restore is judged]', () => {
    const files = readdirSync(MIGS).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort();
    const db = copy();
    must(`CREATE FUNCTION public.qa_noop() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
      CREATE TRIGGER qa_unlisted BEFORE INSERT ON public.journal_line FOR EACH ROW EXECUTE FUNCTION public.qa_noop();`, db);
    const r = check(db, { here: tree(files.slice(0, -1)) });
    expect({ kind: r.kind, err: r.kind === 'PASS' ? '' : r.text }).toEqual({ kind: 'PASS', err: '' });
    expect(r.text).toContain(`; unlisted-trigger check not run (migrations: ${files.length} of ${files.length - 1})`);
  });
  it('no migration files beside the checkout: "L4 could not be read"  [red if: an empty count reads as a match or a skip]', () => {
    const r = check(base, { here: tree([]) });
    expect({ kind: r.kind, text: r.text.replace(NEWEST, '; newest entry <ts>') }).toEqual({ kind: 'FAIL', text: 'dump: L4 could not be read; newest entry <ts>' });
  });
  it('L4X answers in a shape it does not have: "L4 could not be read"  [red if: a malformed answer passes]', () => {
    const r = check(base, { tag: 'L4X', mode: 'filter', filter: 's/.*/garbage/' });
    expect(r.fired, 'the shim saw /* L4X */').toBe(true);
    expect(r.text.replace(NEWEST, '; newest entry <ts>')).toBe('dump: L4 could not be read; newest entry <ts>');
  });
});

describe('C4: every read picked by its tag fails as its own sub-check, on both instances', () => {
  const READS: [string, string][] = [['L3C', 'L3'], ['L3S', 'L3'], ['L3T', 'L3'], ['L4M', 'L4'], ['L4V', 'L4'], ['L4T', 'L4'], ['L4F', 'L4'], ['L1', 'L1'], ['L2', 'L2'], ['L3N', 'L3']];
  it.each(READS)('T2: /* %s */ failing: one DR9 FAIL line "%s could not be read"  [red if: the read has no tag, or its failure is lost]', (tag, sub) => {
    for (const inst of ['dump', 'base'] as const) {
      const r = check(base, { inst, tag, mode: 'fail' });
      expect(r.fired, `the shim saw /* ${tag} */`).toBe(true);
      expect({ inst, kind: r.kind, lines: r.lines, text: r.text.replace(NEWEST, '; newest entry <ts>') }).toEqual({ inst, kind: 'FAIL', lines: 1, text: `${inst}: ${sub} could not be read; newest entry <ts>` });
    }
  });
  it.each([['one row short', '$d'], ['a mode no trigger has', '1s/|A$/|Z/'], ['one row over', '$p']])('T3: L4T\'s one answer %s: "L4 could not be read"  [red if: L4 judges a partial answer]', (_, f) => {
    const r = check(base, { tag: 'L4T', mode: 'filter', filter: f });
    expect(r.fired).toBe(true);
    expect(r.text.replace(NEWEST, '; newest entry <ts>')).toBe('dump: L4 could not be read; newest entry <ts>');
  });
  it.each(['L0E', 'L0J', 'L0I'])('T4: /* %s */ failing: "L0 could not be read", and stderr carries "simulated failure"  [red if: a failed count reads as a number]', (tag) => {
    const r = check(base, { tag, mode: 'fail' });
    expect(r.fired).toBe(true);
    expect(r.kind).toBe('FAIL');
    expect(r.text).toMatch(/^dump: L0 could not be read; newest entry /);
    expect(r.err).toContain('simulated failure');
  });
  it('the tags are unique, and every tag a query of ledger_check, chain_check or restore_point carries is named in the comment above LEDGER_TABLES  [red if: a query has no tag or two share one]', () => {
    const lib = readFileSync(join(INFRA, 'backup', 'restore-lib.sh'), 'utf8');
    const used = [...lib.matchAll(/"\/\* ([A-Z0-9]+) \*\/[ "]/g)].map((m) => m[1]!);
    expect(new Set(used).size, `duplicates in ${used.join(' ')}`).toBe(used.length);
    const from = lib.indexOf('# Query tags');
    expect(from, 'the tag comment').toBeGreaterThan(-1);
    const head = lib.slice(from, lib.indexOf("LEDGER_TABLES='", from));
    for (const t of used.filter((x) => x !== 'LEX')) expect(head, t).toMatch(new RegExp(`\\b${t}\\b`)); // LEX is ledger_exists, outside C4's three
    for (const t of ['L0M', 'L1', 'L2', 'L3N', 'L3C', 'L3S', 'L3T', 'L3A', 'L4M', 'L4V', 'L4T', 'L4X', 'L0E', 'L0J', 'L0I', 'L0N', 'DR4R']) expect(used, t).toContain(t);
  });
});

// On the pre-build lib every case above is red for one shared cause (its ledger_check still takes L5's <T> and prints no DR9 line here), so each
// criterion is also shown red by its own plant on HEAD's lib: the plant removes exactly that criterion, and the case's own assertion flips.
describe('each criterion shown red by one plant on the built lib', () => {
  it('C2 plant (L3T reads no journal_line): the line-only tombstone passes, so the C2 case would be red', () => {
    const db = copy();
    const [e] = entities(db);
    tombstone(db, e!, `DELETE FROM public.entity_journal_counter WHERE entity_id = '${e}'; DELETE FROM public.journal_chain WHERE entity_id = '${e}'; DELETE FROM public.journal_entry WHERE entity_id = '${e}';`);
    expect(check(db).kind).toBe('FAIL');
    const r = check(db, { here: tree(undefined, [' or exists (select 1 from public.journal_line l where l.entity_id = en.id)', '']) });
    expect(r.kind, r.text).toBe('PASS');
  });
  it('C3 plant (the unlisted part never added): the planted unlisted trigger passes, so the C3 case would be red', () => {
    const db = copy();
    must(`CREATE FUNCTION public.qa_noop() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
      CREATE TRIGGER qa_unlisted BEFORE INSERT ON public.journal_line FOR EACH ROW EXECUTE FUNCTION public.qa_noop();`, db);
    expect(check(db).kind).toBe('FAIL');
    const r = check(db, { here: tree(undefined, ['part 4 "L4 a trigger not on the list is on a ledger table: $unlisted"', ':']) });
    expect(r.kind, r.text).toBe('PASS');
  });
  it('C4 plant (the L3C query untagged): the shim can no longer pick it, so the T2 case would be red', () => {
    const r = check(base, { tag: 'L3C', mode: 'fail', here: tree(undefined, ['"/* L3C */ select', '"select']) });
    expect({ fired: r.fired, kind: r.kind }).toEqual({ fired: false, kind: 'PASS' });
  });
});
