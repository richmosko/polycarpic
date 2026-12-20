// POLY-209d: the Trust and Corporation templates (ruling §1.2, §1.3, §1.7, §2; T1, T2). Expected rows are template-rows.md @ f78bc359,
// parsed (helpers/chart-templates.ts), never literals; the label rows and counts are the ruling's. Every entity is made through createEntity
// of @poly/tenancy as poly_app (T2: never as superuser, so the shape guard and the grants are on). Titles end [red if: <mutation>].
// Red before the build: no trust or corporation template (0060), createEntity takes no chart, chartTemplates does not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { BASE_COUNT, acct } from './helpers/chart';
import { BASE_GROUP_NAMES, CORP_LABELS, TPL_CONTRA, TPL_COUNT, createAs, templateFile, type TplKey, type TplRow } from './helpers/chart-templates';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const FILE: Record<TplKey, TplRow[]> = { trust: templateFile('trust'), corporation: templateFile('corporation') };
const rows = (sql: string) => must(sql, f.db).rows;
const n = (sql: string) => Number(rows(sql)[0]![0]);
/** The entity's own-making rows (no system_key) as TplRow, by number. */
const seeded = (e: string): TplRow[] => rows(`SELECT a.number, a.name, p.number, a.class, a.normal_side, a.contra, coalesce(a.tax_tag, '')
    FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
    WHERE a.entity_id = '${e}' AND a.system_key IS NULL ORDER BY a.number COLLATE "C"`)
  .map(([number, name, parent, cls, side, contra, tag]) => ({ number: number!, name: name!, parent: parent!, cls: cls!, side: side!, contra: contra === 't', tag: tag! }));
const templateData = (key: TplKey): TplRow[] => rows(`SELECT number, name, parent_number, class, normal_side, contra, coalesce(tax_tag, '')
    FROM public.chart_template_account WHERE template_key = '${key}' AND system_key IS NULL ORDER BY number COLLATE "C"`)
  .map(([number, name, parent, cls, side, contra, tag]) => ({ number: number!, name: name!, parent: parent!, cls: cls!, side: side!, contra: contra === 't', tag: tag! }));
const chartTemplateOf = (e: string) => rows(`SELECT coalesce(chart_template, 'NULL') FROM public.entity WHERE id = '${e}'`)[0]![0];

describe('the approved file itself', () => {
  // Guards the parser: a file the test cannot read makes every equality below vacuous.
  it('parses to Trust 55 and Corporation 70 rows, the ruling\'s contra rows, and every parent a base root or a row of the file [red if: the parser drifts from the file]', () => {
    for (const key of ['trust', 'corporation'] as const) {
      expect(FILE[key].length, key).toBe(TPL_COUNT[key]);
      expect(FILE[key].filter((r) => r.contra).map((r) => r.number), key).toEqual(TPL_CONTRA[key]);
      const numbers = new Set(FILE[key].map((r) => r.number));
      for (const r of FILE[key]) expect(['1000', '2000', '3000', '4000', '5010', '6000', '7000'].includes(r.parent) || numbers.has(r.parent), `${key} ${r.number}`).toBe(true);
    }
  });
});

describe('chart_template data (§1.2, §1.3)', () => {
  it('the template keys are bare, base, corporation, person, trust [red if: a key is missing or named otherwise]', () => {
    expect(rows(`SELECT key FROM public.chart_template ORDER BY key`).map((r) => r[0])).toEqual(['bare', 'base', 'corporation', 'person', 'trust']);
  });
  // Mutant: a row missing, renumbered, renamed, under another parent, on the wrong side, its contra or tag lost.
  it.each(['trust', 'corporation'] as const)('chart_template_account for %s equals the approved file row for row (number, name, parent, class, side, contra, tag) [red if: any cell differs]', (key) => {
    expect(templateData(key)).toEqual(FILE[key]);
  });
  // §1.3: the label rows carry a base system_key and number, parent NULL, the base class and side, and only name.
  it('Corporation holds exactly three label rows: 5010 (POLY-243), 6000, 7000 with the base system_key, class and side, parent NULL; Trust holds none [red if: a label row is missing, misnamed, parented, or on Trust]', () => {
    const got = rows(`SELECT system_key, number, name, coalesce(parent_number, ''), class, normal_side, contra FROM public.chart_template_account
      WHERE template_key = 'corporation' AND system_key IS NOT NULL ORDER BY number`);
    expect(got).toEqual(Object.entries(CORP_LABELS).map(([key, [num, name]]) => [key, num, name, '', 'expense', 'debit', 'f']));
    expect(n(`SELECT count(*) FROM public.chart_template_account WHERE template_key = 'trust' AND system_key IS NOT NULL`)).toBe(0);
  });
  it('chart_template_for_type maps person and household to person, trust to trust, business to corporation, holding to bare [red if: a type maps elsewhere]', () => {
    const m = Object.fromEntries(rows(`SELECT system_key, template_key FROM public.chart_template_for_type WHERE system_key IS NOT NULL`).map((r) => [r[0]!, r[1]!]));
    expect(m).toEqual({ person: 'person', household: 'person', trust: 'trust', business: 'corporation', holding: 'bare' });
  });
});

describe('T2: each type created through createEntity as poly_app, no chart chosen (NULL: the type\'s template)', () => {
  // Mutant: the seed run as the definer only in a test (the guard skipped); a row inserted twice; a template applied to the wrong type.
  it.each([['trust', 'trust'], ['business', 'corporation']] as const)('%s: base + the %s template, every row equal to the file; chart_template stays NULL [red if: a row differs, the count is off, or NULL is written as a key]', async (type, key) => {
    const e = await createAs(f, O, type);
    expect(chartTemplateOf(e)).toBe('NULL');
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`)).toBe(BASE_COUNT + TPL_COUNT[key]);
    expect(seeded(e)).toEqual(FILE[key]);
  });
  it('holding: base only, the base group names [red if: holding is given a template]', async () => {
    const e = await createAs(f, O, 'holding');
    expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}'`)).toBe(BASE_COUNT);
    for (const [key, name] of Object.entries(BASE_GROUP_NAMES)) expect(acct(f.db, e, key).name, key).toBe(name);
  });
});

describe('T1: Corporation\'s group names come from its label rows; the label rows are never inserted', () => {
  // T1 as ruled: an apply that inserts the label rows fails the guard first, so creation itself is the first assertion.
  it('a Business is created; 5150\'s parent is the base 5010 row (system_key investment_expense), named "Operating expenses"; one row per group number [red if: a label row is inserted, or the name is not taken]', async () => {
    const e = await createAs(f, O, 'business');
    const g = acct(f.db, e, 'investment_expense');
    expect([g.number, g.name]).toEqual(['5010', 'Operating expenses']); // POLY-243 K1: the investment group is 5010
    expect(rows(`SELECT p.id FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id WHERE a.entity_id = '${e}' AND a.number = '5150'`)).toEqual([[g.id]]);
    for (const [key, [num, name]] of Object.entries(CORP_LABELS)) {
      expect(acct(f.db, e, key).name, key).toBe(name);
      expect(n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND number = '${num}'`), num).toBe(1);
    }
  });
  it('a Trust keeps the base group names [red if: the label rows reach another template]', async () => {
    const e = await createAs(f, O, 'trust');
    for (const [key, name] of Object.entries(BASE_GROUP_NAMES)) expect(acct(f.db, e, key).name, key).toBe(name);
  });
});

describe('§1.4, §1.7, §2: a template chosen at setup', () => {
  // Any type may choose any template (lead's call 2); the choice is recorded in chart_template.
  it.each([
    ['holding', 'trust'], ['trust', 'corporation'], ['business', 'trust'], ['person', 'corporation'], ['business', 'bare'], ['trust', 'person'],
  ] as const)('a %s created with the %s template is seeded with it and records it [red if: the type map wins over the choice, or the choice is not written]', async (type, template) => {
    const e = await createAs(f, O, type, { template });
    expect(chartTemplateOf(e)).toBe(template);
    const own = n(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NULL`);
    if (template === 'trust' || template === 'corporation') expect(seeded(e)).toEqual(FILE[template]);
    else if (template === 'bare') expect(own).toBe(0);
    else expect(own).toBe(71); // POLY-65's Person template (person-template.md, pinned in chart-templates.test.ts)
    expect(acct(f.db, e, 'investment_expense').name).toBe(template === 'corporation' ? 'Operating expenses' : BASE_GROUP_NAMES.investment_expense);
  });
  it('a template key that is not one of the four is refused by createEntity, nothing created [red if: an unknown key reaches the INSERT and seeds bare]', async () => {
    const before = n(`SELECT count(*) FROM public.entity`);
    await expect(createAs(f, O, 'trust', { template: 'base' })).rejects.toBeTruthy();
    await expect(createAs(f, O, 'trust', { template: 'nope' })).rejects.toBeTruthy();
    expect(n(`SELECT count(*) FROM public.entity`)).toBe(before);
  });
});

describe('§2 reads: chartTemplates (the chooser\'s options and preselection)', () => {
  // Criterion 2: the type's template is preselected. The chooser reads `suggests`; the counts feed the option lines and toasts.
  it('four options in order person, trust, corporation, bare, with their counts and the types each suggests [red if: an option, an order, a count or a suggestion differs]', async () => {
    const got: any[] = await f.tenant(O, (tx) => L.chartTemplates(tx));
    expect(got.map((t) => ({ key: t.key, categories: t.categories, others: t.others, suggests: [...t.suggests].sort() }))).toEqual([
      { key: 'person', categories: 71, others: 0, suggests: ['household', 'person'] },
      { key: 'trust', categories: 49, others: 6, suggests: ['trust'] },
      { key: 'corporation', categories: 64, others: 6, suggests: ['business'] },
      { key: 'bare', categories: 0, others: 0, suggests: ['holding'] },
    ]);
  });
});

describe('§2 picker data: groupNumber, groupName, depth on postableAccounts and entryAccounts', () => {
  // Mutant: the group name read from the base template instead of the entity's stored row; depth counted from the group, not the class root.
  it('a Corporation\'s 5155 Opening inventory sits in group 5010 "Operating expenses"; a Trust\'s 5155 in "Investment expenses" (POLY-243) [red if: the group name is not the entity\'s own]', async () => {
    for (const [type, name] of [['business', 'Operating expenses'], ['trust', BASE_GROUP_NAMES.investment_expense]] as const) {
      const e = await createAs(f, O, type);
      for (const read of ['postableAccounts', 'entryAccounts'] as const) {
        const list: any[] = await f.tenant(O, (tx) => L[read](tx, e));
        const row = list.find((r) => r.number === '5155');
        expect(row, `${type} ${read}`).toBeTruthy();
        expect([row.groupNumber, row.groupName], `${type} ${read}`).toEqual(['5010', name]);
        const parent = list.find((r) => r.number === '5150');
        expect(row.depth, `${type} ${read}: a child is one deeper than its parent`).toBe(parent.depth + 1);
      }
    }
  });
});
