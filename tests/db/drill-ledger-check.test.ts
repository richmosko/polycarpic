// POLY-190 C2, C3, C4 (ruling §5) at the function level: restore-lib.sh's `ledger_check <dump|base> <container>` sourced and run against a clone
// on this harness's stock Postgres (LEDGER_DB names the clone), so no restore is needed. A `docker` shim fails or filters the calls picked by their
// `/* <tag> */` (C4: never by query text). Expected texts are the ruling's and the lib's existing R15 texts. The full-drill cases are in
// tests/infra/backup. The harness is helpers/ledger-check.ts; QA_DRILL_INFRA (tests only) points the run at another checkout's infra/.
// The cases run concurrently: each only reads its own database (base, empty, or a copy of base), and a ledger_check is mostly waiting on psql.
// Titles end [red if: <fault>].
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { check, copy, dbs, entities, INFRA, MIGS, NEWEST, setupLedgerCheck, teardownLedgerCheck, tombstone, tree } from './helpers/ledger-check';
import { must } from './helpers/pg';

beforeAll(() => setupLedgerCheck({ empty: true }));
afterAll(teardownLedgerCheck);
const NOOP = `CREATE FUNCTION public.qa_noop() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;`;
const UNLISTED = `${NOOP} CREATE TRIGGER qa_unlisted BEFORE INSERT ON public.journal_line FOR EACH ROW EXECUTE FUNCTION public.qa_noop();`;
/** Entity e tombstoned with its counter, chain and entries gone but its lines left: the C2 fault. */
const lineOnly = (db: string, e: string) =>
  tombstone(db, e, `DELETE FROM public.entity_journal_counter WHERE entity_id = '${e}'; DELETE FROM public.journal_chain WHERE entity_id = '${e}'; DELETE FROM public.journal_entry WHERE entity_id = '${e}';`);

describe.concurrent('control', () => {
  it('the clone as it is: one DR9 PASS line, every ledger trigger armed, no unlisted-trigger note, no tombstone note  [red if: the fixture is not a clean ledger]', async () => {
    const r = await check(dbs.base);
    expect({ kind: r.kind, lines: r.lines, err: r.kind === 'PASS' ? '' : r.err.slice(-300) }).toEqual({ kind: 'PASS', lines: 1, err: '' });
    expect(r.text).toMatch(/^dump: \d+ entities, \d+ entries, \d+ lines; every entry balances, every trial balance is zero, numbers are gapless and counters in step, (\d+) of \1 ledger triggers armed \(migrations: \d+\); newest entry \S+$/);
  });
});

describe.concurrent('ruling §1 case (b) at the function level: a ledger with zero journal entries passes DR9', () => {
  it('a migrated clone with entities, accounts and counters but no entry: PASS on both instances, "0 entries, 0 lines", "newest entry none"  [red if: an empty ledger is a fault (L5 survives)]', async () => {
    expect(must(`SELECT count(*) FROM public.journal_entry`, dbs.empty).rows[0]![0], 'a real ledger with no entries, not a mocked answer').toBe('0');
    const runs = await Promise.all((['dump', 'base'] as const).map(async (inst) => ({ inst, r: await check(dbs.empty, { inst }) })));
    for (const { inst, r } of runs) {
      expect({ inst, kind: r.kind, text: r.kind === 'PASS' ? '' : r.text }).toEqual({ inst, kind: 'PASS', text: '' });
      expect(r.text).toMatch(/^[a-z]+: \d+ entities, 0 entries, 0 lines; .*; newest entry none$/);
    }
  });
});

describe.concurrent('C2 (D3): a tombstone that still holds journal lines is a fault; its accounts are information', () => {
  it('a tombstoned entity whose entries are gone but whose lines remain: L3 "1 tombstoned entities hold a counter row or journal rows"  [red if: L3T does not read journal_line]', async () => {
    const db = copy();
    const [e] = entities(db);
    lineOnly(db, e!);
    expect(must(`SELECT count(*) FROM public.journal_line WHERE entity_id = '${e}'`, db).rows[0]![0], 'the plant left lines and no entry').not.toBe('0');
    const r = await check(db);
    expect(r.kind).toBe('FAIL');
    expect(r.text).toMatch(/^dump: L3 1 tombstoned entities hold a counter row or journal rows; newest entry \S+; tombstoned entities hold \d+ accounts \(information\)$/);
  });
  it('a clean tombstone that keeps only its accounts: PASS, the line ending "; tombstoned entities hold <n> accounts (information)" with n its account count  [red if: accounts are a fault, or not reported]', async () => {
    const db = copy();
    const [e] = entities(db);
    const n = must(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`, db).rows[0]![0];
    tombstone(db, e!, `DELETE FROM public.journal_line WHERE entity_id = '${e}'; DELETE FROM public.journal_chain WHERE entity_id = '${e}'; DELETE FROM public.journal_entry WHERE entity_id = '${e}'; DELETE FROM public.entity_journal_counter WHERE entity_id = '${e}';`);
    const r = await check(db);
    expect({ kind: r.kind, err: r.kind === 'PASS' ? '' : r.text }).toEqual({ kind: 'PASS', err: '' });
    expect(r.text).toMatch(new RegExp(`; newest entry \\S+; tombstoned entities hold ${n} accounts \\(information\\)$`));
  });
  it('the tombstone account count unreadable (L3A): "L3 could not be read", never a pass  [red if: an unreadable count is silent]', async () => {
    const r = await check(dbs.base, { tag: 'L3A', mode: 'fail' });
    expect(r.tags, 'the shim saw /* L3A */').toEqual(['L3A']);
    expect({ kind: r.kind, text: r.text.replace(NEWEST, '; newest entry <ts>') }).toEqual({ kind: 'FAIL', text: 'dump: L3 could not be read; newest entry <ts>' });
  });
});

describe.concurrent('C3 (D5): a trigger the list does not name, on a ledger table or ENABLE ALWAYS anywhere', () => {
  it('two planted (journal_line in mode O, an app table in mode A): one L4 part, sorted  [red if: the unlisted check is missing, or reads only one of the two scopes]', async () => {
    const db = copy();
    must(`${UNLISTED}
      CREATE TRIGGER qa_always BEFORE INSERT ON app.tx_identity FOR EACH ROW EXECUTE FUNCTION public.qa_noop();
      ALTER TABLE app.tx_identity ENABLE ALWAYS TRIGGER qa_always;`, db);
    const r = await check(db);
    expect(r.kind).toBe('FAIL');
    expect(r.text.replace(NEWEST, '; newest entry <ts>')).toBe('dump: L4 a trigger not on the list is on a ledger table: app.tx_identity.qa_always (mode A), journal_line.qa_unlisted (mode O); newest entry <ts>');
  });
  it('a non-ALWAYS trigger on a table outside the ledger set is not reported  [red if: the scope is every trigger]', async () => {
    const db = copy();
    must(`${NOOP} CREATE TRIGGER qa_elsewhere BEFORE INSERT ON public.entity FOR EACH ROW EXECUTE FUNCTION public.qa_noop();`, db);
    expect((await check(db)).kind).toBe('PASS');
  });
  it('the checkout holds one migration fewer than the instance: PASS, the check not run, "; unlisted-trigger check not run (migrations: <m> of <m-1>)"  [red if: an older restore is judged]', async () => {
    const files = readdirSync(MIGS).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort();
    const db = copy();
    must(UNLISTED, db);
    const r = await check(db, { here: tree(files.slice(0, -1)) });
    expect({ kind: r.kind, err: r.kind === 'PASS' ? '' : r.text }).toEqual({ kind: 'PASS', err: '' });
    expect(r.text).toContain(`; unlisted-trigger check not run (migrations: ${files.length} of ${files.length - 1})`);
  });
  it('no migration files beside the checkout: "L4 could not be read"  [red if: an empty count reads as a match or a skip]', async () => {
    const r = await check(dbs.base, { here: tree([]) });
    expect({ kind: r.kind, text: r.text.replace(NEWEST, '; newest entry <ts>') }).toEqual({ kind: 'FAIL', text: 'dump: L4 could not be read; newest entry <ts>' });
  });
  it('L4X answers in a shape it does not have: "L4 could not be read"  [red if: a malformed answer passes]', async () => {
    const r = await check(dbs.base, { tag: 'L4X', mode: 'filter', filter: 's/.*/garbage/' });
    expect(r.tags, 'the shim saw /* L4X */').toEqual(['L4X']);
    expect(r.text.replace(NEWEST, '; newest entry <ts>')).toBe('dump: L4 could not be read; newest entry <ts>');
  });
});

describe.concurrent('C4: every read picked by its tag fails as its own sub-check, on both instances', () => {
  // Ten tags in four runs: at most one tag per sub-check in a run, so the line names each sub-check the run failed, and the shim's log names each
  // tag it hit. (A failed L4M ends L4's reads, so the other L4 tags each take their own run.) The instance only names the line, so the base
  // instance is shown once, on the run that fails four sub-checks.
  const GROUPS: [string[], string[]][] = [
    [['L1', 'L2', 'L3C', 'L4M'], ['L1', 'L2', 'L3', 'L4']],
    [['L3S', 'L4V'], ['L3', 'L4']],
    [['L3T', 'L4T'], ['L3', 'L4']],
    [['L3N', 'L4F'], ['L3', 'L4']],
  ];
  it.each(GROUPS)('T2: tags %j failing together: one DR9 FAIL line naming %j as "could not be read", each tag seen by the shim  [red if: a read has no tag, or its failure is lost]', async (tags, subs) => {
    const insts = (tags.includes('L1') ? ['dump', 'base'] : ['dump']) as ('dump' | 'base')[];
    const runs = await Promise.all(insts.map(async (inst) => ({ inst, r: await check(dbs.base, { inst, tag: tags.join(' '), mode: 'fail' }) })));
    for (const { inst, r } of runs) {
      expect(r.tags, 'the tags the shim failed').toEqual([...tags].sort());
      expect({ inst, kind: r.kind, lines: r.lines, text: r.text.replace(NEWEST, '; newest entry <ts>') })
        .toEqual({ inst, kind: 'FAIL', lines: 1, text: `${inst}: ${subs.map((s) => `${s} could not be read`).join('; ')}; newest entry <ts>` });
    }
  });
  it.each([['one row short', '$d'], ['a mode no trigger has', '1s/|A$/|Z/'], ['one row over', '$p']])('T3: L4T\'s one answer %s: "L4 could not be read"  [red if: L4 judges a partial answer]', async (_, f) => {
    const r = await check(dbs.base, { tag: 'L4T', mode: 'filter', filter: f });
    expect(r.tags).toEqual(['L4T']);
    expect(r.text.replace(NEWEST, '; newest entry <ts>')).toBe('dump: L4 could not be read; newest entry <ts>');
  });
  it('T4: /* L0E */, /* L0J */ and /* L0I */ failing: "L0 could not be read", each seen by the shim, and stderr carries "simulated failure"  [red if: a failed count reads as a number]', async () => {
    const r = await check(dbs.base, { tag: 'L0E L0J L0I', mode: 'fail' });
    expect(r.tags).toEqual(['L0E', 'L0I', 'L0J']);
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
describe.concurrent('each criterion shown red by one plant on the built lib', () => {
  it('C2 plant (L3T reads no journal_line): the line-only tombstone passes, so the C2 case would be red', async () => {
    const db = copy();
    const [e] = entities(db);
    lineOnly(db, e!);
    const [built, planted] = await Promise.all([check(db), check(db, { here: tree(undefined, [' or exists (select 1 from public.journal_line l where l.entity_id = en.id)', '']) })]);
    expect(built.kind).toBe('FAIL');
    expect(planted.kind, planted.text).toBe('PASS');
  });
  it('C3 plant (the unlisted part never added): the planted unlisted trigger passes, so the C3 case would be red', async () => {
    const db = copy();
    must(UNLISTED, db);
    const [built, planted] = await Promise.all([check(db), check(db, { here: tree(undefined, ['part 4 "L4 a trigger not on the list is on a ledger table: $unlisted"', ':']) })]);
    expect(built.kind).toBe('FAIL');
    expect(planted.kind, planted.text).toBe('PASS');
  });
  it('C4 plant (the L3C query untagged): the shim can no longer pick it, so the T2 case would be red', async () => {
    const r = await check(dbs.base, { tag: 'L3C', mode: 'fail', here: tree(undefined, ['"/* L3C */ select', '"select']) });
    expect({ fired: r.fired, kind: r.kind }).toEqual({ fired: false, kind: 'PASS' });
  });
});
