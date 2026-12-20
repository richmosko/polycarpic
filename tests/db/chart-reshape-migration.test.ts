// POLY-243d: migration 0067 over rows that already exist (ruling.md K1, K6, K7, K10, K11, §2 P1-P11; security-ruling.md SC4-SC6,
// SC8-SC11, SC16, the write-sequence check). The chain is cut before 0067, a world is planted (helpers/reshape at0066), the chain is run.
// Expected values are the ruling's. Each case names its mutant. Plant runs (SC5, P6, P2, SC16) rewrite the copy's 0067 and are recorded
// in process/cairn/reviews/POLY-243/plants.md. Red until 0067 is written: the K checks fail on the data (no Expenses row).
import { beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { expectRefused, runAs } from './helpers/ledger';
import { expectTextOrderIsTreeOrder } from './helpers/move';
import {
  CORP_NAME, GROUPS, KINDS, OLD_NAME, SHORT_NAME, at0066, bodyFrom, expectFiveRoots, plantMigration, replaceOnce, runText, snapshot, triggersOf, untouched,
  type OldWorld, type Snap,
} from './helpers/reshape';

const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;
/** The checks that raised: a raised message ends with its count and holds no `%`, while RAISE literals quoted with the failed query hold their placeholders. */
const fired = (r: ReturnType<OldWorld['run']>): string[] => [...new Set([...runText(r).matchAll(/0067 (P\d+|SC\d+): [^\n%"]*?\(\d+\)(?!')/g)].map((m) => m[1]!))];
const keyId = (w: OldWorld, e: string, k: string) => one(w.db, `SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = '${k}'`);

describe('0067 over planted rows', () => {
  let w: OldWorld;
  let r: ReturnType<OldWorld['run']>;
  let before: Snap;
  let after: Snap;
  let rowsBefore: Record<string, string>;
  let trigBefore: string[][];
  let seqBefore: Record<string, number>;
  let auditBefore: string[][];
  const names: Record<string, Record<string, string>> = {};
  beforeAll(() => {
    w = at0066();
    before = snapshot(w.db);
    rowsBefore = untouched(w.db);
    trigBefore = triggersOf(w.db);
    seqBefore = Object.fromEntries(Object.values(w.e).map((e) => [e, Number(one(w.db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${e}'`))]));
    auditBefore = must(`SELECT kind, count(*)::text FROM public.audit_event WHERE kind LIKE 'account.%' GROUP BY 1 ORDER BY 1`, w.db).rows as string[][];
    for (const [k] of KINDS) names[k] = Object.fromEntries(GROUPS.map((g) => [g, one(w.db, `SELECT name FROM public.ledger_account WHERE entity_id = '${w.e[k]}' AND system_key = '${g}'`)]));
    r = w.run();
    after = snapshot(w.db);
  }, 180_000);

  it('the run succeeds', () => { expect(r.code, runText(r)).toBe(0); });
  it('the world is the one the ruling describes: old names on the seeded groups, corporation\'s own, the trust\'s user name', () => {
    for (const k of ['person', 'household', 'holding', 'bare']) expect(names[k], k).toEqual(OLD_NAME);
    expect(names.corporation).toEqual(CORP_NAME);
    expect(names.trust!.deductible_expense).toBe('QA gifts and giving');
  });
  // Mutants: Expenses missing or twice; a group left a root; a sixth root; wrong number, class, side or currency on Expenses; 5000 kept on the group.
  it.each(KINDS.map(([k]) => k))('K1/P5: %s has exactly five roots, Expenses is 5000 and holds exactly the three groups (5010, 6000, 7000)', (k) => {
    expectFiveRoots(w.db, w.e[k]!, k);
  });
  // Mutant: a group's id replaced (lines and rules point by uuid); 6000 or 7000 renumbered.
  it('K1/P8: every account keeps its id; the only changes are the 5000->5010 number, the three parents and the K7 renames, counted exactly', () => {
    const changes: string[] = [];
    for (const [id, b] of before) {
      const a = after.get(id);
      expect(a, `account ${b.number} of ${b.entity} still exists`).toBeTruthy();
      for (const f of ['number', 'parent', 'name', 'tag', 'cls', 'key'] as const) if (a![f] !== b[f]) changes.push(`${b.key || b.number}:${f}`);
    }
    const live = KINDS.length;
    const count = (s: string) => changes.filter((c) => c === s).length;
    expect(count('investment_expense:number'), 'one renumber per entity').toBe(live);
    for (const g of GROUPS) expect(count(`${g}:parent`), `${g} re-parented once per entity`).toBe(live);
    // K7: person, household, holding, bare rename all three; trust renames two (its deductible group carries a user name); corporation none.
    for (const g of GROUPS) expect(count(`${g}:name`), `${g} renamed`).toBe(g === 'deductible_expense' ? 4 : 5);
    expect(changes.length, changes.join(', ')).toBe(live + 3 * live + 14);
    expect(after.size - before.size, 'one new row per entity (Expenses)').toBe(live);
  });
  // Mutants: rename by system_key without the name check (corporation or a user's name lost); Equity touched; Corporation's 7000 renamed.
  it('K7: seeded old names become the short names; corporation and a user-chosen name are kept; Equity keeps "Equity"', () => {
    const now = (k: string, g: string) => one(w.db, `SELECT name FROM public.ledger_account WHERE entity_id = '${w.e[k]}' AND system_key = '${g}'`);
    for (const k of ['person', 'household', 'holding', 'bare']) for (const g of GROUPS) expect(now(k, g), `${k} ${g}`).toBe(SHORT_NAME[g]);
    for (const g of GROUPS) expect(now('corporation', g), `corporation ${g}`).toBe(CORP_NAME[g]);
    expect(now('trust', 'deductible_expense')).toBe('QA gifts and giving');
    expect(now('trust', 'investment_expense')).toBe(SHORT_NAME.investment_expense);
    for (const [k] of KINDS) expect(now(k, 'equity'), k).toBe('Equity');
  });
  // Mutant: the category block renumbered along with the group (5050 -> 5060); the child moved.
  it('categories under the investment group keep number, parent, tag and name; 7990 and its children keep theirs', () => {
    for (const id of [w.ids.cat!, w.ids.catChild!, w.ids.legacy!, w.ids.legacyChild!, w.ids.legacyGrand!]) expect(after.get(id), id).toEqual(before.get(id));
  });
  // Mutant: a renumber that breaks C-collation order (5010 sorted after 5050 would still be right; a 5000-NNN child would not).
  it.each(KINDS.map(([k]) => k))('K6/P9: %s sorts by number (C collation) in depth-first tree order', (k) => { expectTextOrderIsTreeOrder(w.db, w.e[k]!); });
  // Mutants: a line moved, a chain row rewritten, a provider map or tax tag edited, an amount changed.
  it('K10: journal entries, lines, chain rows, provider_category_map, tax_tag and every per-account sum are byte-for-byte the same', () => {
    expect(untouched(w.db)).toEqual(rowsBefore);
  });
  // Mutants: a trigger left DISABLEd or re-enabled plain (mode O); a trigger added or dropped.
  it('K11/P10: the ledger_account triggers are the same set in the same modes, every one ALWAYS', () => {
    expect(triggersOf(w.db)).toEqual(trigBefore);
    expect(triggersOf(w.db).filter(([, m]) => m !== 'A')).toEqual([]);
  });
  // Mutant: FORCE left off on a table (step 0 or the audit insert) - RLS then binds the owner no more.
  it('SC6: FORCE row-level security is back on every table the migration took it off', () => {
    const t = ['ledger_account', 'entity', 'entity_type', 'tax_tag', 'chart_template', 'chart_template_account', 'chart_template_for_type', 'audit_event'];
    const rows = must(`SELECT relname, relforcerowsecurity::text FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN (${t.map((x) => `'${x}'`).join(', ')}) ORDER BY 1`, w.db).rows;
    expect(rows).toEqual([...t].sort().map((x) => [x, 'true']));
  });
  // Mutant (SC4): a window row written with another class, side, currency or depth (the disabled guard would have refused it).
  it('SC4: the four rows written in the windows have what the shape guard checks: expense, debit, not contra, no nature or custodian, USD, depth 1 under Expenses', () => {
    for (const [k] of KINDS) for (const g of GROUPS) {
      expect(must(`SELECT c.class, c.normal_side, c.contra::text, coalesce(c.nature_class, '-'), coalesce(c.custodial_account_id::text, '-'), (c.currency = p.currency)::text, p.system_key, coalesce(p.parent_id::text, 'root')
        FROM public.ledger_account c JOIN public.ledger_account p ON p.id = c.parent_id WHERE c.entity_id = '${w.e[k]}' AND c.system_key = '${g}'`, w.db).rows, `${k} ${g}`)
        .toEqual([['expense', 'debit', 'false', '-', '-', 'true', 'expenses', 'root']]);
    }
  });
  // Mutant: write-sequence triggers silenced (a pre-reshape export would pass as current).
  it('the write sequence moved for every reshaped entity', () => {
    for (const e of Object.values(w.e)) expect(Number(one(w.db, `SELECT seq FROM app.entity_write_seq WHERE entity_id = '${e}'`)), e).toBeGreaterThan(seqBefore[e]!);
  });
  // Mutants: no event; one per row; a name in the payload; an actor that reads as a user; ids that are not the changed rows.
  it.each(KINDS.map(([k]) => k))('SC8/SC10: %s has exactly one chart.reshaped event with the ruled actor and payload ids', (k) => {
    const e = w.e[k]!;
    const ev = must(`SELECT coalesce(actor_user_id::text, '-'), actor, payload::text FROM public.audit_event WHERE entity_id = '${e}' AND kind = 'chart.reshaped'`, w.db).rows;
    expect(ev.length, 'one event').toBe(1);
    expect(ev[0]!.slice(0, 2)).toEqual(['-', 'system:migration']);
    const p = JSON.parse(ev[0]![2]!);
    expect(p.migration).toBe('0067');
    expect(p.expenses_account_id).toBe(keyId(w, e, 'expenses'));
    expect([...p.parented].map((x: any) => [x.account_id, x.system_key, x.from_parent_id, x.to_parent_id]).sort())
      .toEqual(GROUPS.map((g) => [keyId(w, e, g), g, null, keyId(w, e, 'expenses')]).sort());
    expect(p.renumbered).toEqual([{ account_id: keyId(w, e, 'investment_expense'), from_number: '5000', to_number: '5010' }]);
    const renamed = [...before].filter(([id, b]) => b.entity === e && after.get(id)!.name !== b.name).map(([id, b]) => [id, b.key]).sort();
    expect([...p.renamed].map((x: any) => [x.account_id, x.system_key]).sort(), 'renamed = the rows whose name changed').toEqual(renamed);
    const text = ev[0]![2]!;
    for (const n of [...Object.values(OLD_NAME), ...Object.values(SHORT_NAME), 'Expenses']) expect(text.includes(n), `no name in the payload: ${n}`).toBe(false);
  });
  // Mutant: the audit trigger's skip removed (the reshape then also writes account.moved / renumbered / renamed).
  it('SC11: no account.* event is written by the migration', () => {
    expect(must(`SELECT kind, count(*)::text FROM public.audit_event WHERE kind LIKE 'account.%' GROUP BY 1 ORDER BY 1`, w.db).rows).toEqual(auditBefore);
  });
  // Mutant: a P5 check limited to live entities hides a stray group root; a group nested under a group.
  it('SC16: over the whole table no group-keyed row is a root and no account has two group ancestors', () => {
    expect(one(w.db, `SELECT count(*) FROM public.ledger_account WHERE system_key IN ('investment_expense', 'deductible_expense', 'living_expense') AND parent_id IS NULL`)).toBe('0');
    expect(one(w.db, `WITH RECURSIVE up AS (SELECT a.id AS start, a.parent_id, 0 AS g FROM public.ledger_account a
        UNION ALL SELECT up.start, p.parent_id, up.g + (p.system_key IN ('income', 'investment_expense', 'deductible_expense', 'living_expense'))::int FROM public.ledger_account p JOIN up ON p.id = up.parent_id)
      SELECT count(*) FROM (SELECT start FROM up GROUP BY start HAVING max(g) > 1) x`)).toBe('0');
  });
  // Mutant: the K3 walk reads the root (expenses) and lets the old 7990 child take postings again.
  it('SC13.1 on migrated data: a new manual line on the old 7990 child is refused 23514 "takes no postings"', () => {
    const P = w.e.person!;
    const r = runAs(w.db, null, `BEGIN;
      INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '00000000-0000-4000-8000-000000243001', NULL, 'session');
      WITH en AS (INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ('${P}', '2026-02-01', 'qa 243 new', 'manual') RETURNING id)
      INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) SELECT id, '${P}', 1, '${w.ids.legacyChild}', 'USD', 5, 5 FROM en;
      COMMIT;`);
    expectRefused(r, '23514', `journal line posts to account ${w.ids.legacyChild}, which takes no postings`, '7990 child');
  });
});

// ---- plant runs: each must fail on its own message, and leave the database at 0066 ----------------------------------------------
describe('plants on the copy of 0067 (plants.md)', () => {
  const unchanged = (w: OldWorld) => {
    expect(one(w.db, `SELECT count(*) FROM public.ledger_account WHERE system_key = 'expenses'`), 'the transaction rolled back: no Expenses row').toBe('0');
    expect(one(w.db, `SELECT count(*) FROM public.ledger_account WHERE system_key = 'investment_expense' AND number = '5000' AND parent_id IS NULL`)).toBe(String(KINDS.length));
  };
  // SC5: window B closed with plain ENABLE (mode O, which replica mode skips) must fail P10, not another check.
  it('SC5 plant: window B re-enables ledger_account_40_parent_lock with plain ENABLE -> the run fails on P10', () => {
    const w = at0066();
    plantMigration(w, (s) => replaceOnce(s, /ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock/, 'ENABLE TRIGGER ledger_account_40_parent_lock', 'SC5'));
    const r = w.run();
    expect(r.code, 'the run fails').not.toBe(0);
    // A raised message ends with its count; the RAISE literals quoted with the failed query end in (%), so they never match.
    expect(fired(r), 'only P10 fired').toEqual(['P10']);
    unchanged(w);
  }, 180_000);
  // SC13.6: 0067 with the old postable body left in place (its CREATE OR REPLACE removed) must fail P6.
  it('P6 plant: 0067 without its journal_line_postable replacement -> the run fails on P6', () => {
    const w = at0066();
    plantMigration(w, (s) => replaceOnce(s, /-- @plant:postable-begin[\s\S]*?-- @plant:postable-end/, '', 'P6'));
    const r = w.run();
    expect(r.code).not.toBe(0);
    expect(fired(r), 'only P6 fired').toEqual(['P6']);
    unchanged(w);
  }, 180_000);
  // R6/P2: a 5000-NNN account (the full-block fallback) would read as a child of Expenses; P2 is a hard refusal.
  it('P2 plant: a 5000-001 account already exists -> the run fails on P2', () => {
    const w0 = at0066();
    const P = w0.e.person!;
    must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape;
      INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag)
        SELECT '${P}', '5000-001', 'QA fallback', 'expense', 'debit', 'USD', id, 'investment_expense' FROM public.ledger_account WHERE entity_id = '${P}' AND system_key = 'investment_expense';
      ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`, w0.db);
    const r = w0.run();
    expect(r.code).not.toBe(0);
    expect(fired(r), 'only P2 fired').toEqual(['P2']);
    unchanged(w0);
  }, 180_000);
  // SC16: a purged entity whose ledger rows were left behind -> refuse, never reshape only the live ones.
  it('SC16 plant: a purged entity still holding ledger rows -> the run refuses', () => {
    const w = at0066();
    must(`UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${w.e.holding}'`, w.db);
    const r = w.run();
    expect(r.code).not.toBe(0);
    expect(fired(r), 'only SC16 fired').toEqual(['SC16']);
    expect(one(w.db, `SELECT count(*) FROM public.ledger_account WHERE system_key = 'expenses'`)).toBe('0');
  }, 180_000);
  // SC17.2/3: one DROP of a working table removed -> the migration's own final check refuses (nothing of the working set may commit).
  it('SC17 plant: 0067 without DROP TABLE app.p0067_post -> the run fails on SC17', () => {
    const w = at0066();
    plantMigration(w, (s) => replaceOnce(s, /DROP TABLE app\.p0067_post;/, '', 'SC17'));
    const r = w.run();
    expect(r.code).not.toBe(0);
    expect(fired(r), `only SC17 fired: ${runText(r).slice(-600)}`).toEqual(['SC17']);
    unchanged(w);
  }, 180_000);
  // The plant anchors are taken from the source the ruling names, so a plant can never match nothing.
  it('the old postable body the runtime plants re-apply is 0054\'s and reads the root', () => {
    expect(bodyFrom('0054', 'journal_line_postable')).toMatch(/WHERE u\.parent_id IS NULL/);
  });
});
