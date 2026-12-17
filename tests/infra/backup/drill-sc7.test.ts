// POLY-229: the DR9 and DR12 cases across the 0058 version cut-over, split out of drill.test.ts so the two files run on two CI shards (same stack, same head).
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

describe('DR9 on a chain across the 0058 version cut-over (SC7, §8.12): each case is one real run on the seeded stack', () => {
  const DUMP_LINE = /^(\s*)if restore_dump; then SC_DUMP=\$SC; else SC_DUMP=''; fi\s*$/m;
  const BASE_LINE = /^(\s*)if restore_base; then SC_BASE=\$SC; else SC_BASE=''; fi\s*$/m;
  const dr12 = (out: string) => lines(out, 'DR12').map((l) => `${l.kind} ${l.text}`).sort();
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
  // POLY-215 (seceng, drill-sc7 ruling): exactly 58 rows whatever migrations follow (0059 made "delete the newest row" leave 59). 0059 is not undone:
  // DR9 at record 58 never reads the contra objects.
  const TO_58 = 'DELETE FROM drizzle.__drizzle_migrations WHERE id NOT IN (SELECT id FROM drizzle.__drizzle_migrations ORDER BY id LIMIT 58);';
  const LOOK_BEFORE_0058 = `DROP TABLE public.journal_entry_original CASCADE; DROP TRIGGER journal_chain_10_version ON public.journal_chain;
${TO_58}`;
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
    for (const i of ['dump', 'base']) expect(dr9Of(r.out, i)?.text).toContain(`, ${UNTAGGED_COUNT} of ${UNTAGGED_COUNT} ledger triggers armed (migrations: 58); newest entry `);
  }, 600_000);
  it('SC7, AC 6: a chain holding both versions (rows 1–2 at version 1, the rest at 2) reads PASS (verify.sql) on both instances', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: rehash(2), base: rehash(2) }) });
    expect(dr12(r.out), r.out.slice(-1800)).toEqual(['base', 'dump'].map((i) => `PASS ${i}: 2 entities, 7 entries chained and verified (verify.sql)`));
  }, 600_000);
  it('SC7, A1.3, A2.6: a dump rewritten to look pre-0058 (rows after the 58th deleted, link table and version guard dropped) that keeps its version-2 rows: DR9 PASSes it (138 of 138), DR12 FAILs it (verify-v1.sql reports unknown_alg); the other copy PASSes  [red if: the picker hides a v2 row]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: LOOK_BEFORE_0058 }) });
    expect(dr9Of(r.out, 'dump')?.text, r.out.slice(-1800)).toContain(`${UNTAGGED_COUNT} of ${UNTAGGED_COUNT} ledger triggers armed (migrations: 58)`);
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
  // POLY-215 seceng S12 (drill-sc7 ruling): the @60 mirror of the case above; its CI plant (the entry dropped from LEDGER_TRIGGERS) shows the list half.
  it('S12: a dump at the head (record 60) with ledger_account_46_contra dropped: FAIL DR9 on dump naming it, without its @60 tag; base PASSes  [red if: the @60 tag hides a required trigger]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: 'DROP TRIGGER ledger_account_46_contra ON public.ledger_account;' }) });
    const d = lines(r.out, 'DR9');
    expect(d.find((l) => /^"?dump: /.test(l.text)), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL' });
    expect(dr9Of(r.out, 'dump')!.text).toContain('L4 a ledger trigger is missing or not ENABLE ALWAYS: ledger_account.ledger_account_46_contra (mode absent)');
    expect(dr9Of(r.out, 'dump')!.text).not.toContain('@60');
    expect(d.find((l) => /^"?base: /.test(l.text))?.kind).toBe('PASS');
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR9\b/);
  }, 600_000);
  it('A2.3: the link table dropped while the record is at the head (60): FAIL DR9 "the migration record (60) and the schema disagree (journal_entry_original absent)"  [red if: a schema missing its table passes on the record alone]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: 'DROP TABLE public.journal_entry_original CASCADE;' }) });
    expect(dr9Of(r.out, 'dump'), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL' });
    expect(dr9Of(r.out, 'dump')!.text).toContain(`L4 the migration record (${MIGRATIONS}) and the schema disagree (journal_entry_original absent)`);
    expect(last(r.out)).toMatch(/^DRILL FAILED: .*\bDR9\b/);
  }, 600_000);
  it('A2.3: the record says 58 while the link table is present: FAIL DR9 "the migration record (58) and the schema disagree (journal_entry_original present)"  [red if: a record lowered to skip the 9 triggers passes]', () => {
    plant();
    const r = lap.run('drill.sh', DRILL(beforeOf(SET)), { infra: tamperedFile({ dump: TO_58 }) });
    expect(dr9Of(r.out, 'dump'), r.out.slice(-1800)).toMatchObject({ kind: 'FAIL' });
    expect(dr9Of(r.out, 'dump')!.text).toContain('L4 the migration record (58) and the schema disagree (journal_entry_original present)');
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

});
