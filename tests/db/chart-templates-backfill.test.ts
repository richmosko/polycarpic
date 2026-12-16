// POLY-209d: migration 0060's backfill over entities that already exist (ruling Addendum 4 as corrected @ c87b4ec0, point 4 and §5; seceng-209-read.md
// § Addendum 4 @ c2787509, A4-T1 to A4-T5). Every case starts from a database at 0059 that holds a live Trust, Business and Person planted before 0060,
// then runs 0060 (and anything after it) through the real runner in one transaction. An empty database never shows the 55006 fault, so no case
// starts from one. Mutant copies of 0060 prove each guard fires. Titles end [red if: <wrong build>].
// Red before the build: there is no 0060.
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { REAL_MIGRATIONS, dbEnv, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';
import { tenantBy } from './helpers/handle';
import { BASE_GROUP_NAMES } from './helpers/chart-templates';

const tag60 = (): string => {
  const t = (journalOf(REAL_MIGRATIONS).entries as { tag: string }[]).map((e) => e.tag).find((x) => x.startsWith('0060_'));
  expect(t, 'the chain has 0060').toBeDefined();
  return t!;
};

/** A database at 0059 and a migrations dir holding the rest (0060 optionally mutated); run() applies them in one runner call. */
function at0059(mutate?: (sql: string) => string) {
  const dir = mkdtempSync(join(tmpdir(), 'poly209-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const t60 = tag60();
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0060') });
  const db = freshDb();
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  if (mutate) {
    const f = readdirSync(dir).find((x) => x === `${t60}.sql`)!;
    const before = readFileSync(join(dir, f), 'utf8');
    const after = mutate(before);
    expect(after, 'the mutation changed 0060 (a no-op mutant proves nothing)').not.toBe(before);
    writeFileSync(join(dir, f), after);
  }
  return { db, run: () => { setJournal(dir, full); return migrateCli(db, dir); } };
}

type Plant = { owner: string; trust: string; business: string; person: string; personUser: string };
/**
 * Superuser plant at 0059, through the creator trigger (an identity marker, triggers on), so each founder is seated as owner. The owner is enrolled
 * (a second step), so the copy after the migration may create a Business. `lowerFounder` then lowers the Business founder's seat to manager with
 * the triggers off (A4-T4's fault).
 */
function plant(db: string, o: { lowerFounder?: boolean } = {}): Plant {
  const owner = randomUUID();
  const personUser = randomUUID();
  const [trust, business, person] = [randomUUID(), randomUUID(), randomUUID()];
  must(`INSERT INTO public."user" (id, name, email, email_verified) VALUES ('${owner}', 'Plant Owner', 'owner.${owner.slice(0, 8)}@qa.test', true), ('${personUser}', 'Plant Person', 'person.${personUser.slice(0, 8)}@qa.test', true)`, db);
  must(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${owner}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${owner}'; COMMIT;`, db);
  const asUser = (uid: string, sql: string) => must(`BEGIN;
    SET LOCAL session_replication_role = replica;
    INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${uid}', NULL, 'session');
    SET LOCAL session_replication_role = origin;
    ${sql}
    COMMIT;`, db);
  asUser(owner, `INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
    ('${trust}', (SELECT id FROM public.entity_type WHERE system_key = 'trust'), 'Planted Trust', 'trust_grantor', '${owner}'),
    ('${business}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Planted Business', 'business_c_corp', '${owner}');`);
  asUser(personUser, `INSERT INTO public.entity (id, type_id, name, tax_classification, self_user_id) VALUES
    ('${person}', (SELECT id FROM public.entity_type WHERE system_key = 'person'), 'Plant Person', 'individual', '${personUser}');`);
  // the fixture's own check: each founder holds owner before 0060
  expect(must(`SELECT count(*) FROM public.membership WHERE user_id = '${owner}' AND role = 'owner' AND entity_id IN ('${trust}', '${business}')`, db).rows[0]![0], 'plant: founders seated').toBe('2');
  if (o.lowerFounder) must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.membership SET role = 'manager' WHERE entity_id = '${business}' AND user_id = '${owner}'; COMMIT;`, db);
  return { owner, trust, business, person, personUser };
}
const val = (db: string, sql: string) => must(sql, db).rows[0]![0]!;
const templateOf = (db: string, e: string) => val(db, `SELECT coalesce(chart_template, 'NULL') FROM public.entity WHERE id = '${e}'`);
const forced = (db: string) => must(`SELECT relname, relforcerowsecurity FROM pg_class WHERE oid IN ('public.entity'::regclass, 'public.entity_type'::regclass) ORDER BY relname`, db).rows;
const hasColumn = (db: string) => val(db, `SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'entity' AND column_name = 'chart_template'`);

describe('A4-T1 / point 4: the planted world migrates to head', () => {
  let m: ReturnType<typeof at0059>;
  let p: Plant;
  let r: ReturnType<typeof migrateCli>;
  beforeAll(() => { m = at0059(); p = plant(m.db); r = m.run(); });

  it('the run succeeds with a Trust and a Business present [red if: 55006 (FORCE with the founder trigger\'s events pending), or the backfill raises]', () => {
    expect(r.code, r.err + r.out).toBe(0);
  });
  it('the Trust and the Business hold \'bare\', the Person NULL [red if: a build without the backfill (both NULL), or one that touches a Person]', () => {
    expect([templateOf(m.db, p.trust), templateOf(m.db, p.business), templateOf(m.db, p.person)]).toEqual(['bare', 'bare', 'NULL']);
  });
  it('A4-T3: FORCE row level security is back on entity and entity_type [red if: a closing FORCE is dropped]', () => {
    expect(forced(m.db)).toEqual([['entity', 't'], ['entity_type', 't']]);
  });
  it('the founders still hold owner and no planted entity gained a template row [red if: the backfill re-seeds]', () => {
    expect(val(m.db, `SELECT count(*) FROM public.membership WHERE user_id = '${p.owner}' AND role = 'owner'`)).toBe('2');
    for (const e of [p.trust, p.business]) expect(val(m.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NULL`), e).toBe('0');
  });
  // Point 4's copy: the planted Business is the source, through copyChart as its founder on this database.
  it('copying the planted Business gives the base group names and adds or removes no template row [red if: the copy reads NULL as the Corporation template]', async () => {
    vi.resetModules();
    const st: any = await import('../../packages/db/src/startup.ts');
    await st.close();
    st.configure({ app: dbEnv('poly_app', m.db), auth: dbEnv('poly_auth', m.db), worker: dbEnv('poly_worker', m.db), max: 2 });
    try {
      const idx: any = await import('../../packages/db/src/index.ts');
      const L: any = await import('../../packages/ledger/src/index.ts');
      const tenant = tenantBy(idx, m.db);
      const made = await tenant(p.owner, (tx: any) => L.copyChart(tx, { name: 'Copy of Planted Business', type: 'business', tax: 'business_c_corp', copyFrom: p.business }));
      expect([made.categories, made.others]).toEqual([0, 0]);
      expect(templateOf(m.db, made.id)).toBe('bare');
      expect(val(m.db, `SELECT count(*) FROM public.ledger_account WHERE entity_id = '${made.id}' AND system_key IS NULL`)).toBe('0');
      for (const [key, name] of Object.entries(BASE_GROUP_NAMES)) expect(val(m.db, `SELECT name FROM public.ledger_account WHERE entity_id = '${made.id}' AND system_key = '${key}'`), key).toBe(name);
    } finally { await st.close(); }
  });
});

describe('mutants of 0060: each guard fires on the planted world', () => {
  // A4-T1: without the IMMEDIATE, the FORCE meets the founder trigger's pending events. This is what proves the plant is live.
  it('without SET CONSTRAINTS … IMMEDIATE, the run fails with 55006 and the database stays at 0059 [red if: the plant does not reach the fault]', () => {
    const m = at0059((sql) => sql.replace(/^\s*SET CONSTRAINTS\s+(public\.)?"?entity_z91_founder_holds_owner"?\s+IMMEDIATE\s*;.*$/gim, ''));
    plant(m.db);
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain('55006');
    expect(hasColumn(m.db)).toBe('0');
  });
  // A4-T2: with entity_type left FORCE, every check reads zero rows; A4-1's guard must refuse rather than pass 0 = 0.
  it('A4-T2: without the entity_type bracket, the run raises and nothing commits [red if: a build without A4-1 commits a backfill that did nothing]', () => {
    const m = at0059((sql) => sql.replace(/^\s*ALTER TABLE\s+(public\.)?"?entity_type"?\s+(NO\s+)?FORCE ROW LEVEL SECURITY\s*;.*$/gim, ''));
    const p = plant(m.db);
    const r = m.run();
    expect(r.code, 'the run must not commit').not.toBe(0);
    expect(hasColumn(m.db)).toBe('0');
    expect(must(`SELECT count(*) FROM public.entity WHERE id IN ('${p.trust}', '${p.business}')`, m.db).rows[0]![0]).toBe('2');
  });
});

describe('A4-T4: the founder check fires inside the migration', () => {
  it('a live Business whose founder was lowered: the run fails 23514 ("the founding owner must hold owner"), 0059 stays, FORCE still on [red if: the IMMEDIATE is dropped (55006 instead)]', () => {
    const m = at0059();
    plant(m.db, { lowerFounder: true });
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain('23514');
    expect(r.err + r.out).toContain('the founding owner must hold owner');
    expect(r.err + r.out).not.toContain('55006');
    expect(hasColumn(m.db)).toBe('0');
    expect(forced(m.db)).toEqual([['entity', 't'], ['entity_type', 't']]);
  });
});

describe('A4-T5: the source of 0060', () => {
  const sql = () => readFileSync(join(REAL_MIGRATIONS, `${tag60()}.sql`), 'utf8');
  /** The text from the first NO FORCE to the last FORCE that closes it, comments and statement breakpoints removed. */
  const bracket = (): string => {
    const s = sql().replace(/--> statement-breakpoint/g, '').replace(/--[^\n]*/g, '');
    const open = s.search(/ALTER TABLE\s+(public\.)?"?entity(_type)?"?\s+NO\s+FORCE ROW LEVEL SECURITY/i);
    expect(open, '0060 opens a NO FORCE bracket').toBeGreaterThan(-1);
    const closes = [...s.matchAll(/ALTER TABLE\s+(public\.)?"?entity(_type)?"?\s+FORCE ROW LEVEL SECURITY\s*;/gi)].filter((x) => x.index! > open);
    expect(closes.length, 'two closing FORCE statements').toBe(2);
    return s.slice(open, closes[1]!.index! + closes[1]![0].length);
  };
  it('no SET CONSTRAINTS ALL; the founder trigger is set IMMEDIATE, then DEFERRED again [red if: ALL is used, or the trigger is left IMMEDIATE]', () => {
    const s = sql();
    expect(s).not.toMatch(/SET CONSTRAINTS\s+ALL/i);
    const imm = s.search(/SET CONSTRAINTS\s+(public\.)?"?entity_z91_founder_holds_owner"?\s+IMMEDIATE/i);
    const def = s.search(/SET CONSTRAINTS\s+(public\.)?"?entity_z91_founder_holds_owner"?\s+DEFERRED/i);
    expect([imm > -1, def > imm]).toEqual([true, true]);
  });
  it('inside the bracket: the two NO FORCE, one DO block (the UPDATE and its checks), the two SET CONSTRAINTS and the two FORCE, nothing else [red if: another statement sits between NO FORCE and FORCE]', () => {
    const b = bracket();
    const blocks = [...b.matchAll(/DO\s+(\$\w*\$)[\s\S]*?\1\s*;/g)];
    expect(blocks.length, 'one DO block').toBe(1);
    expect(blocks[0]![0]).toMatch(/UPDATE\s+public\.entity\b[\s\S]*SET\s+chart_template\s*=\s*'bare'/i);
    const rest = b.replace(blocks[0]![0], '').split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const allowed = [
      /^ALTER TABLE (public\.)?"?entity(_type)?"? NO FORCE ROW LEVEL SECURITY$/i,
      /^ALTER TABLE (public\.)?"?entity(_type)?"? FORCE ROW LEVEL SECURITY$/i,
      /^SET CONSTRAINTS (public\.)?"?entity_z91_founder_holds_owner"? (IMMEDIATE|DEFERRED)$/i,
    ];
    for (const st of rest) expect(allowed.some((re) => re.test(st)), st).toBe(true);
    expect(rest.length).toBe(6);
  });
});
