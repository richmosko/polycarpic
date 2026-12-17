// POLY-220f: SC16 and ruling §3.9 gate-check.sql (Addendum 2 §2): the gate refuses each planted fault on the feed objects and fails on an overlap or a
// second open range planted with the guard disabled (seceng §12's form: a superuser transaction on a per-file clone that ends in ROLLBACK, the gate run
// INSIDE it). The expected FAIL wording follows the existing lines' phrasing (`table X: row-level security`, `trigger N on T: missing`,
// `function F: owner is poly_owner`); the overlap line's words are the builder's, so it is matched by /overlap|open range/i (a wording gap goes to architect-220).
// Positive control: the clean clone passes, and so does a clone with a legal ended-then-open history.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { gateSql } from './helpers/gate-sql';
import { ROOT, must, server } from './helpers/pg';
import { connect, disconnect } from './helpers/web-api';
import { custodialOf, world, type World } from './helpers/posting';
import { plantRange } from './helpers/feeds';

const GATE_SQL = gateSql().trim().replace(/;\s*$/, ''); // POLY-190: with the trigger list bound, as gate-check.sh binds it
function runIn(db: string, script: string): string {
  const s = server();
  const argv = s.container
    ? ['docker', ['exec', '-i', s.container, 'psql', '-X', '-tA', '-v', 'ON_ERROR_STOP=0', '-U', 'postgres', '-d', db, '-f', '-']] as const
    : ['psql', ['-X', '-tA', '-v', 'ON_ERROR_STOP=0', s.superUrl.replace(/\/[^/]*$/, `/${db}`), '-f', '-']] as const;
  const r = spawnSync(argv[0], [...argv[1]], { encoding: 'utf8', input: script, timeout: 280_000, maxBuffer: 64 * 1024 * 1024 });
  return `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
}
/** The gate's output with `plant` applied inside a transaction that is rolled back. `applied` proves the plant ran. */
const gateWith = (db: string, plant: string): string => runIn(db, `BEGIN;\n${plant};\nSELECT 'applied';\n${GATE_SQL};\nROLLBACK;\n`);

let db: string;
let w: World;
let ended: string; // custodial with a legal ended range
let open: string; // custodial with a legal open range
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  ended = (await custodialOf(db, w.e, w.owner.handle, 'checking', 'GateEnded')).custodial;
  open = (await custodialOf(db, w.e, w.owner.handle, 'checking', 'GateOpen')).custodial;
  const a = plantRange(db, w, { custodial: ended, kind: 'started', start: '2026-01-01' });
  plantRange(db, w, { custodial: ended, kind: 'ended', start: '2026-01-01', end: '2026-02-01', supersedes: a, feedId: a });
  plantRange(db, w, { custodial: open, kind: 'started', start: '2026-01-01' });
}, 120_000);
afterAll(() => disconnect());
// every plant runs inside BEGIN..ROLLBACK; none may leave the guard disabled for the next case (a leaked 'D' would make later cases see a broken database)
afterEach(() => {
  expect(must(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'custodial_feed_range_10_guard'`, db).rows, 'the guard is ENABLE ALWAYS after every case').toEqual([['A']]);
});

const GUARD_OFF = 'ALTER TABLE public.custodial_feed_range DISABLE TRIGGER custodial_feed_range_10_guard';
const GUARD_ON = 'ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_10_guard';
// the gate requires the guard ENABLE ALWAYS: a plant that switches it off for its insert switches it back on before the gate reads
const plantRows = (sql: string) => `${GUARD_OFF}; ${sql}; ${GUARD_ON}`;
const ins = (c: string, start: string, end: string | null) => `INSERT INTO public.custodial_feed_range (entity_id, custodial_account_id, feed_id, kind, starts_on, ends_on, actor_user_id)
  SELECT '${w.e}', '${c}', gen_random_uuid(), 'started', DATE '${start}', ${end ? `DATE '${end}'` : 'NULL'}, '${w.owner.id}'`;

describe('the gate on a clean clone with ranges', () => {
  it('prints exactly `gate: pass` with an ended range and an open range on separate accounts, and with an ended-then-open history on one', () => {
    expect(gateWith(db, 'SELECT 1').split('\n').filter(Boolean)).toEqual(expect.arrayContaining(['applied', 'gate: pass']));
    const out = gateWith(db, plantRows(`${ins(ended, '2026-02-01', null)}`)); // starts on the end day: legal, the old range is [01-01, 02-01)
    expect(out).toContain('gate: pass');
  });
});

describe('SC16: an overlap or a second open range planted with the guard off makes the gate FAIL, inside the rolled-back transaction', () => {
  it('overlap: a range that starts inside the ended one', () => {
    const out = gateWith(db, plantRows(`${ins(ended, '2026-01-15', '2026-03-01')}`));
    expect(out).toContain('applied');
    expect(out).toContain('FAIL');
    expect(out).toMatch(/overlap|open range/i);
    expect(out).not.toContain('gate: pass');
  });
  it('two open ranges on one account', () => {
    const out = gateWith(db, plantRows(`${ins(open, '2026-06-01', null)}`));
    expect(out).toContain('applied');
    expect(out).toContain('FAIL');
    expect(out).toMatch(/overlap|open range/i);
  });
  it('the plant rolled back: the gate passes again on the same clone', () => {
    expect(gateWith(db, 'SELECT 1')).toContain('gate: pass');
  });
});

describe('the new objects are on the gate (ruling §3.9): each plant is refused with the broken object named', () => {
  const T = 'public.custodial_feed_range';
  const G = 'custodial_feed_range_10_guard';
  const plants: [name: string, sql: string, expected: string][] = [
    ['table dropped', `DROP TABLE ${T} CASCADE`, `table ${T}: missing`],
    ['FORCE ROW LEVEL SECURITY off', `ALTER TABLE ${T} NO FORCE ROW LEVEL SECURITY`, `table ${T}: row-level security`],
    ['guard trigger dropped', `DROP TRIGGER ${G} ON ${T}`, `trigger ${G} on ${T}: missing`],
    ['guard trigger disabled', `ALTER TABLE ${T} DISABLE TRIGGER ${G}`, `trigger ${G} on ${T}: tgenabled = D`],
    ['guard made a definer', 'ALTER FUNCTION app.guard_feed_range() SECURITY DEFINER', 'app.guard_feed_range'],
    ['poly_app SELECT is the only grant: INSERT granted', `GRANT INSERT ON ${T} TO poly_app`, 'custodial_feed_range'],
    ['poly_worker SELECT granted', `GRANT SELECT ON ${T} TO poly_worker`, 'custodial_feed_range'],
    ...['app.map_provider_account(uuid,uuid,uuid,date)', 'app.move_feed_start(uuid,uuid,date,text)'].flatMap((f): [string, string, string][] => [
      [`${f} dropped`, `DROP FUNCTION ${f} CASCADE`, `function ${f}: missing`],
      [`${f} owned by poly_owner`, `ALTER FUNCTION ${f} OWNER TO poly_owner`, `function ${f}: owner is poly_owner`],
      [`${f} made an invoker`, `ALTER FUNCTION ${f} SECURITY INVOKER`, `function ${f}: not SECURITY DEFINER`],
      [`${f} EXECUTE revoked from poly_app`, `REVOKE EXECUTE ON FUNCTION ${f} FROM poly_app`, `function ${f}: poly_app cannot execute it`],
      [`${f} EXECUTE to poly_worker`, `GRANT EXECUTE ON FUNCTION ${f} TO poly_worker`, `function ${f}: poly_worker can execute it`],
    ]),
    ...['app.end_connection_feeds()', 'app.check_import_feed()', 'app.audit_feed_range()'].flatMap((f): [string, string, string][] => [
      [`${f} dropped`, `DROP FUNCTION ${f} CASCADE`, `function ${f}: missing`],
      [`${f} made an invoker`, `ALTER FUNCTION ${f} SECURITY INVOKER`, `function ${f}: not SECURITY DEFINER`],
      [`${f} EXECUTE to poly_app`, `GRANT EXECUTE ON FUNCTION ${f} TO poly_app`, `function ${f}: poly_app can execute it`],
    ]),
    ['feed_start_at not executable by poly_app', 'REVOKE EXECUTE ON FUNCTION app.feed_start_at(uuid,uuid,date) FROM poly_app', 'app.feed_start_at'],
    ['import-check trigger dropped (journal_entry)', 'DROP TRIGGER journal_entry_48_import_feed ON public.journal_entry', 'trigger journal_entry_48_import_feed on public.journal_entry: missing'],
    ['import-check trigger dropped (draft)', 'DROP TRIGGER draft_48_import_feed ON public.draft', 'trigger draft_48_import_feed on public.draft: missing'],
  ];
  it(`holds exactly ${plants.length} plants  [red if: a plant drops out of the table]`, () => {
    expect(plants).toHaveLength(29);
  });
  it.each(plants)('%s', (_name, sql, expected) => {
    const out = gateWith(db, sql);
    expect(out, `the plant did not apply: ${out.slice(0, 300)}`).toContain('applied');
    expect(out).toContain('FAIL');
    expect(out).toContain(expected);
    expect(out).not.toContain('gate: pass');
  }, 60_000);
});
