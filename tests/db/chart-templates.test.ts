// POLY-65f row 3: templates are data (ruling §5, §10.2; S6, S20, S26). The Person template's expected rows are read from
// process/cairn/reviews/POLY-65/person-template.md (71 rows, nested), never from literals here: the equality test, the depth and the
// order are pinned against that file. Each case names its mutant.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, expectRefused, ledgerFixture, runAs, type LedgerFx } from './helpers/ledger';
import { BASE_COUNT, BASE_NUMBERS, acct, entityOfType, subtree } from './helpers/chart';

let f: LedgerFx;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

type Row = { number: string; name: string; parent: string; tag: string };
/** Parse the template file: `## NNNN Title` sections, rows `| number | name | parent | tag |` (the 7000 table has no tag column: every row not_deductible). */
function templateFile(): Row[] {
  const text = readFileSync(join(__dirname, '../../process/cairn/reviews/POLY-65/person-template.md'), 'utf8');
  const out: Row[] = [];
  let section = '';
  for (const line of text.split('\n')) {
    const h = /^## (\d{4}) /.exec(line);
    if (h) { section = h[1]!; continue; }
    const m = /^\| (\d{4}) \| (.+?) \| (\d{4}) \|(?: (\w+) \|)?$/.exec(line);
    if (m && section) out.push({ number: m[1]!, name: m[2]!, parent: m[3]!, tag: m[4] ?? (section === '7000' ? 'not_deductible' : '') });
  }
  return out;
}
const FILE = templateFile();
const dataRows = () => must(`SELECT number, name, parent_number, tax_tag FROM public.chart_template_account WHERE template_key = 'person' ORDER BY number COLLATE "C"`, f.db).rows.map(([number, name, parent, tag]) => ({ number: number!, name: name!, parent: parent!, tag: tag ?? '' }));
const n = (sql: string) => Number(must(sql, f.db).rows[0]![0]);
const count = (e: string) => n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`);

describe('the template file itself', () => {
  // Guards the parser: a file the test cannot read would make every equality below vacuous.
  it('parses to the 71 rows the file states, every tag non-empty, every parent a group root or a row of the file', () => {
    expect(FILE.length).toBe(71);
    const numbers = new Set(FILE.map((r) => r.number));
    const roots = new Set(['4000', '5000', '6000', '7000']);
    for (const r of FILE) { expect(r.tag, r.number).not.toBe(''); expect(roots.has(r.parent) || numbers.has(r.parent), r.number).toBe(true); }
  });
});

describe('chart_template data (§1, §5)', () => {
  // Mutant: a template held in code (the table empty), a row's tag or parent different from the file, a row missing.
  it('chart_template_account for person equals the file, row for row', () => {
    expect(dataRows()).toEqual([...FILE].sort((a, b) => (a.number < b.number ? -1 : 1)));
  });
  // Mutant (S26): level-3 rows, a level-1 number off the 50-step, a child outside its parent's P+1..P+49 block, a 5-step lost.
  it('depth and order (S26): two levels below a group; level 1 is a multiple of 50; a child sits in P+1..P+49 on the 5-step', () => {
    const level1 = FILE.filter((r) => ['4000', '5000', '6000', '7000'].includes(r.parent));
    for (const r of level1) expect(Number(r.number) % 50, r.number).toBe(0);
    for (const r of FILE.filter((x) => !level1.includes(x))) {
      expect(level1.some((p) => p.number === r.parent), `${r.number} is level 2`).toBe(true);
      const d = Number(r.number) - Number(r.parent);
      expect(d >= 1 && d <= 49 && d % 5 === 0, `${r.number} under ${r.parent}`).toBe(true);
    }
  });
  // Mutant: a tag valid in another group; 7000 rows carrying anything but not_deductible.
  it('every template tag belongs to the chart_group of its group root (tax_tag table)', () => {
    const grp = new Map(must(`SELECT code, chart_group FROM public.tax_tag`, f.db).rows.map((r) => [r[0]!, r[1]!]));
    const rootGroup: Record<string, string> = { '4': 'income', '5': 'investment_expense', '6': 'deductible_expense', '7': 'living_expense' };
    for (const r of FILE) expect(grp.get(r.tag), r.number).toBe(rootGroup[r.number[0]!]);
  });
  // Mutant: the type map wrong (a household or trust on the wrong template, a user type with no row).
  // POLY-209 (ruling §1.2): trust and business have their own templates since 0060; holding stays bare. Old pin moved, recorded in POLY-209's test-seam.md.
  it('chart_template_for_type maps person and household to person, trust to trust, business to corporation, holding to bare', () => {
    const m = Object.fromEntries(must(`SELECT system_key, template_key FROM public.chart_template_for_type WHERE system_key IS NOT NULL`, f.db).rows.map((r) => [r[0]!, r[1]!]));
    expect(m).toEqual({ person: 'person', household: 'person', trust: 'trust', business: 'corporation', holding: 'bare' });
    expect(must(`SELECT key FROM public.chart_template ORDER BY key`, f.db).rows.map((r) => r[0])).toEqual(['bare', 'base', 'corporation', 'person', 'trust']);
  });
});

describe('the seed per entity type (§10.2)', () => {
  // Mutant: a template applied to the wrong type; a base row missing for any type.
  // POLY-209: trust and business seed their own templates (chart-templates-rows.test.ts); here only the Person template and bare.
  it.each([['person', true], ['household', true], ['holding', false]] as const)('%s: base %s the person template', async (type, withTemplate) => {
    const e = await entityOfType(f, ID.owner, type);
    expect(count(e)).toBe(BASE_COUNT + (withTemplate ? FILE.length : 0));
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NOT NULL`)).toBe(Object.keys(BASE_NUMBERS).length);
    if (withTemplate) {
      const got = must(`SELECT a.number, a.name, p.number, a.tax_tag FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
        WHERE a.entity_id = '${e}' AND a.system_key IS NULL ORDER BY a.number COLLATE "C"`, f.db).rows.map(([number, name, parent, tag]) => ({ number: number!, name: name!, parent: parent!, tag: tag ?? '' }));
      expect(got).toEqual([...FILE].sort((a, b) => (a.number < b.number ? -1 : 1)));
      // every seeded category is a real category: system_key null, class by group, no custodial, no nature class
      expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NULL AND (custodial_account_id IS NOT NULL OR nature_class IS NOT NULL OR tax_tag IS NULL)`)).toBe(0);
      expect(n(`SELECT count(*) FROM public.ledger_account a WHERE a.entity_id = '${e}' AND a.system_key IS NULL AND a.class <> (CASE WHEN a.number LIKE '4%' THEN 'income' ELSE 'expense' END)`)).toBe(0);
    } else {
      expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NULL`)).toBe(0);
    }
  });
  // Mutant: a user-defined type (null system_key) finds no template and the entity is created with no chart, or the creation fails.
  it('a user-defined entity type gets the bare chart (base only)', async () => {
    const name = `qa-chart-user-${Date.now()}`;
    const e = await f.tenant(ID.owner, async (tx) => {
      await f.q(tx, `INSERT INTO public.entity_type (name, kind, owner_user_id) VALUES ($1, 'base', $2)`, [name, ID.owner]);
      await f.q(tx, `INSERT INTO public.entity (type_id, name, tax_classification) VALUES ((SELECT id FROM public.entity_type WHERE name = $1), $2, 'business_pass_through')`, [name, name]);
      return (await f.q(tx, `SELECT id FROM public.entity WHERE name = $1`, [name]))[0].id as string;
    });
    expect(count(e)).toBe(BASE_COUNT);
    expect(acct(f.db, e, 'living_expense').number).toBe('7000');
  });
  // Mutant: the trigger path and the sign-up Person path diverge (the Person made by poly_auth's definer gets no template).
  it('the sign-up Person path (poly_auth provision_person) seeds the same chart', async () => {
    const person = must(`SELECT id FROM public.entity WHERE self_user_id IS NOT NULL LIMIT 1`, f.db).rows[0]![0]!;
    expect(count(person)).toBe(BASE_COUNT + FILE.length);
  });
  // Mutant: apply under session_replication_role = replica skipped (the trigger is ENABLE ALWAYS): a half-made entity.
  it('an entity inserted under session_replication_role = replica is still seeded, template included', () => {
    const r = runAs(f.db, null, `INSERT INTO public.entity (type_id, name, tax_classification, founding_owner_user_id) VALUES ((SELECT id FROM public.entity_type WHERE system_key = 'person'), 'qa-replica-person', 'individual', '${ID.owner}');`, { replica: true });
    expect(r.ok, r.err).toBe(true);
    const e = must(`SELECT id FROM public.entity WHERE name = 'qa-replica-person'`, f.db).rows[0]![0]!;
    expect(count(e)).toBe(BASE_COUNT + FILE.length);
  });
});

describe('S6: the seed works for every inserter and fails closed', () => {
  // Mutant: a multi-row insert in plan order puts a child before its parent and the shape walk finds none: the template must
  // seed regardless of the order its rows were written in.
  it('a template whose child row is listed before its parent seeds correctly, parents resolved', async () => {
    const e = await entityOfType(f, ID.owner, 'holding'); // POLY-209: bare, so 6050 is free (the Trust template holds it since 0060)
    const r = runAs(f.db, null, `BEGIN;
      INSERT INTO public.chart_template (key) VALUES ('qa_reversed');
      INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, tax_tag) VALUES
        ('qa_reversed', '6055', 'Child first', '6050', 'expense', 'debit', 'charitable'),
        ('qa_reversed', '6050', 'Parent second', '6000', 'expense', 'debit', 'charitable');
      SELECT app.apply_chart_template('${e}', 'qa_reversed');
      COMMIT;`);
    expect(r.ok, r.err).toBe(true);
    expect(subtree(f.db, e, 'deductible_expense').filter((x) => x[0]!.startsWith('605'))).toEqual([['6050', 'Parent second', 'charitable', '6000'], ['6055', 'Child first', 'charitable', '6050']]);
  });
  // Mutant (S6 fail closed): a parent the walk cannot see passes the row.
  it('a template row whose tag does not belong to its parent group is refused 23514, nothing inserted', async () => {
    const e = await entityOfType(f, ID.owner, 'holding'); // POLY-209: bare, so 6050 is free (the Trust template holds it since 0060)
    const before = count(e);
    const r = runAs(f.db, null, `BEGIN;
      INSERT INTO public.chart_template (key) VALUES ('qa_wrongtag');
      INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, tax_tag) VALUES ('qa_wrongtag', '6050', 'Wrong', '6000', 'expense', 'debit', 'interest');
      SELECT app.apply_chart_template('${e}', 'qa_wrongtag');
      COMMIT;`);
    expectRefused(r, '23514', /^ledger account .+ tax tag interest does not belong to its group$/);
    expect(count(e)).toBe(before);
  });

  // Seceng pin review item 20 (backend-65 0049): the key format CHECKs. Mutants: no CHECK; a CHECK on one of the two columns only; the bounds off by one.
  it.each([['Upper', 'Upper'], ['a space', 'has space'], ['one character', 'a'], ['41 characters', `a${'b'.repeat(40)}`], ['a leading digit', '1abc']])
  ('chart_template.key: %s is refused 23514 on chart_template_key_check', (_l, key) => {
    expectRefused(runAs(f.db, null, `INSERT INTO public.chart_template (key) VALUES ('${key}');`), '23514',
      'new row for relation "chart_template" violates check constraint "chart_template_key_check"', key);
  });
  it('chart_template_account.template_key is refused 23514 on chart_template_account_template_key_check, before the foreign key', () => {
    expectRefused(runAs(f.db, null, `INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, tax_tag) VALUES ('Bad Key', '6050', 'x', '6000', 'expense', 'debit', 'charitable');`), '23514',
      'new row for relation "chart_template_account" violates check constraint "chart_template_account_template_key_check"');
  });
  it('the passing keys: 2 and 40 characters, lower case, digits and underscores, in both tables', () => {
    for (const key of ['ab', `a${'b'.repeat(39)}`, 'qa_key_9']) {
      const r = runAs(f.db, null, `BEGIN; INSERT INTO public.chart_template (key) VALUES ('${key}');
        INSERT INTO public.chart_template_account (template_key, number, name, parent_number, class, normal_side, tax_tag) VALUES ('${key}', '6050', 'ok', '6000', 'expense', 'debit', 'charitable'); ROLLBACK;`);
      expect(r.ok, `${key}: ${r.err}`).toBe(true);
    }
  });
  // Seceng items 22 to 30: tax_tag is a public vocabulary (no tenant data), so every session reads it; its columns are exactly (code, chart_group).
  it('tax_tag has exactly the columns code and chart_group', () => {
    expect(must(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tax_tag' ORDER BY column_name`, f.db).rows).toEqual([['chart_group'], ['code']]);
  });
  it('an outsider and a session with no identity marker both read all of tax_tag (positive pin: the matrix no longer probes the outsider here)', async () => {
    const total = Number(must(`SELECT count(*) FROM public.tax_tag`, f.db).rows[0]![0]);
    expect(total).toBeGreaterThan(5);
    const outsider = await f.tenant(ID.outsider, (tx) => f.q(tx, `SELECT count(*)::int AS c FROM public.tax_tag`));
    expect(outsider[0].c).toBe(total);
    const bare = runAs(f.db, 'poly_app', `SELECT count(*) FROM public.tax_tag;`);
    expect([bare.ok, bare.out.trim()], bare.err).toEqual([true, String(total)]);
  });
});
