// POLY-243d: what 0067 must look like and what it leaves in the catalog (security-ruling.md SC1-SC3 source test; ruling.md K8 template
// rows, K11 trigger states). The window checker is shown to refuse each fault on a planted text (ALL, USER, session_replication_role, an
// unnamed trigger, a plain ENABLE, a window left open, a second statement in a window, an UPDATE not matched by entity and key, no
// ROW_COUNT check) and to admit a minimal correct pair of windows; then it runs over the real 0067. Red until 0067 is written.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/pg';
import { migrationText, triggersOf } from './helpers/reshape';

const SHAPE = 'ledger_account_30_shape';
const LOCK = 'ledger_account_40_parent_lock';

/**
 * Statements of a SQL text: comments stripped, split on `;`, whitespace collapsed. Statements inside a DO block split the same way; its
 * framing (`DO $x$`, the DECLARE lines, `BEGIN`, `END $x$`) is dropped, since GET DIAGNOSTICS exists only in plpgsql.
 */
function statements(sql: string): string[] {
  const raw = sql.replace(/--[^\n]*/g, ' ').split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const out: string[] = [];
  let decl = false;
  for (let s of raw) {
    if (/^DO \$\w*\$/i.test(s)) { decl = true; s = s.replace(/^DO \$\w*\$\s*(DECLARE\b)?\s*/i, ''); if (!s) continue; }
    if (decl) { if (!/^BEGIN\b/i.test(s)) continue; decl = false; }
    s = s.replace(/^BEGIN\s+/i, '');
    if (/^END \$\w*\$$/i.test(s) || /^BEGIN$/i.test(s)) continue;
    out.push(s);
  }
  return out;
}
/** SC1-SC3 over a migration text. Returns the list of faults; [] means it passes. */
function windowFaults(sql: string): string[] {
  const out: string[] = [];
  if (/session_replication_role/i.test(sql)) out.push('SC1: session_replication_role is used');
  const st = statements(sql);
  const dis = /^ALTER TABLE (?:ONLY )?public\.ledger_account DISABLE TRIGGER (\w+)$/i;
  const ena = /^ALTER TABLE (?:ONLY )?public\.ledger_account ENABLE (ALWAYS |REPLICA )?TRIGGER (\w+)$/i;
  for (const s of st) {
    if (/DISABLE TRIGGER (ALL|USER)\b/i.test(s)) out.push(`SC1: ${s}`);
    else if (/DISABLE TRIGGER/i.test(s) && !dis.test(s)) out.push(`SC1: a DISABLE not of one named ledger_account trigger: ${s}`);
  }
  const windows: { off: string[]; body: string[] }[] = [];
  let open: Set<string> | null = null;
  let cur: { off: string[]; body: string[] } | null = null;
  for (const s of st) {
    const d = dis.exec(s);
    const en = ena.exec(s);
    if (d) {
      const name = d[1]!;
      if (name !== SHAPE && name !== LOCK) out.push(`SC1: DISABLE of ${name}`);
      if (!open) { open = new Set(); cur = { off: [], body: [] }; windows.push(cur); }
      else if (cur!.body.length) out.push(`SC3: DISABLE ${name} after the window's statement`);
      open.add(name); cur!.off.push(name);
      continue;
    }
    if (en) {
      const name = en[2]!;
      if ((en[1] ?? '').trim().toUpperCase() !== 'ALWAYS') out.push(`SC2: ${name} re-enabled without ALWAYS`);
      if (open) { open.delete(name); if (open.size === 0) open = null; }
      continue;
    }
    if (open) cur!.body.push(s);
  }
  if (open) out.push(`SC2: window left open (${[...open].join(', ')})`);
  if (windows.length !== 2) out.push(`SC1: ${windows.length} windows, the ruling has two`);
  const [a, b] = windows;
  if (a && a.off.join() !== SHAPE) out.push(`SC1: window A disables ${a.off.join(', ')}`);
  if (b && [...b.off].sort().join() !== [SHAPE, LOCK].join()) out.push(`SC1: window B disables ${b.off.join(', ')}`);
  windows.forEach((w, i) => {
    const writes = w.body.filter((s) => /^(UPDATE|INSERT|DELETE|MERGE|WITH|TRUNCATE|ALTER|CREATE|DROP|PERFORM|SELECT|EXECUTE)\b/i.test(s));
    const others = w.body.filter((s) => !writes.includes(s) && !/^(GET DIAGNOSTICS|IF |END IF|RAISE |ELSE|ELSIF )/i.test(s));
    const label = i === 0 ? 'A' : 'B';
    if (writes.length !== 1 || !/^UPDATE public\.ledger_account\b/i.test(writes[0] ?? '')) out.push(`SC3: window ${label} holds ${writes.length} writes: ${writes.join(' | ')}`);
    else {
      const u = writes[0]!;
      if (!/\bentity_id\b/.test(u) || !/\bsystem_key\b/.test(u.slice(u.search(/\bWHERE\b/i)))) out.push(`SC3: window ${label} UPDATE is not matched by entity_id and system_key`);
      const after = st.slice(st.indexOf(u) + 1, st.indexOf(u) + 8).join(' ');
      if (!/GET DIAGNOSTICS \w+ = ROW_COUNT/i.test(after)) out.push(`SC3: window ${label} UPDATE has no ROW_COUNT check`);
    }
    if (others.length) out.push(`SC3: window ${label} holds ${others.join(' | ')}`);
  });
  return out;
}

const GOOD = `
ALTER TABLE public.ledger_account DISABLE TRIGGER ${SHAPE};
UPDATE public.ledger_account a SET number = '5010' FROM t WHERE a.entity_id = t.entity_id AND a.system_key = 'investment_expense';
GET DIAGNOSTICS v_n = ROW_COUNT;
IF v_n <> v_want THEN RAISE EXCEPTION 'POLY-243 SC3: %', v_n; END IF;
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ${SHAPE};
INSERT INTO public.ledger_account (number) VALUES ('5000');
ALTER TABLE public.ledger_account DISABLE TRIGGER ${SHAPE};
ALTER TABLE public.ledger_account DISABLE TRIGGER ${LOCK};
UPDATE public.ledger_account a SET parent_id = x.id FROM x WHERE a.entity_id = x.entity_id AND a.system_key IN ('investment_expense', 'deductible_expense', 'living_expense');
GET DIAGNOSTICS v_n = ROW_COUNT;
IF v_n <> 3 * v_want THEN RAISE EXCEPTION 'POLY-243 SC3: %', v_n; END IF;
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ${LOCK};
ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ${SHAPE};`;

describe('SC1-SC3: the window checker refuses each fault and admits the ruled shape', () => {
  it('a minimal correct pair of windows passes', () => { expect(windowFaults(GOOD)).toEqual([]); });
  it.each([
    ['DISABLE TRIGGER ALL', GOOD.replace(`DISABLE TRIGGER ${LOCK}`, 'DISABLE TRIGGER ALL'), /SC1: .*DISABLE TRIGGER ALL/],
    ['DISABLE TRIGGER USER', GOOD.replace(`DISABLE TRIGGER ${LOCK}`, 'DISABLE TRIGGER USER'), /SC1: .*DISABLE TRIGGER USER/],
    ['session_replication_role', `SET LOCAL session_replication_role = replica;${GOOD}`, /SC1: session_replication_role/],
    ['another trigger named', GOOD.replace(`DISABLE TRIGGER ${LOCK}`, 'DISABLE TRIGGER ledger_account_95_write_seq_upd'), /SC1: DISABLE of ledger_account_95_write_seq_upd/],
    ['plain ENABLE (mode O)', GOOD.replace(`ENABLE ALWAYS TRIGGER ${LOCK}`, `ENABLE TRIGGER ${LOCK}`), /SC2: ledger_account_40_parent_lock re-enabled without ALWAYS/],
    ['a window left open', GOOD.replace(`ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ${LOCK};`, ''), /SC2: window left open/],
    ['the INSERT inside window A', GOOD.replace(`ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ${SHAPE};\nINSERT INTO public.ledger_account (number) VALUES ('5000');`, `INSERT INTO public.ledger_account (number) VALUES ('5000');\nALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ${SHAPE};`), /SC3: window A holds 2 writes/],
    ['an UPDATE matched by number only', GOOD.replace(`a.system_key = 'investment_expense'`, `a.number = '5000'`), /SC3: window A UPDATE is not matched/],
    ['no ROW_COUNT check', GOOD.replace(/GET DIAGNOSTICS v_n = ROW_COUNT;\nIF v_n <> 3/, 'IF v_n <> 3'), /SC3: window B UPDATE has no ROW_COUNT check/],
    ['window A disabling the lock too', GOOD.replace(`DISABLE TRIGGER ${SHAPE};\nUPDATE public.ledger_account a SET number`, `DISABLE TRIGGER ${SHAPE};\nALTER TABLE public.ledger_account DISABLE TRIGGER ${LOCK};\nUPDATE public.ledger_account a SET number`), /SC1: window A disables/],
  ])('plant: %s is refused', (_l, text, re) => {
    expect(text, 'the plant changed the text').not.toBe(GOOD);
    expect(windowFaults(text).join('\n')).toMatch(re);
  });
  it('the real 0067 passes the checker', () => { expect(windowFaults(migrationText())).toEqual([]); });
  it('0067 replaces the three bodies with $fn$ quoting, once each, and never ENABLEs a trigger plain', () => {
    const t = migrationText();
    for (const f of ['journal_line_postable()', 'ledger_account_shape()', 'ledger_account_move_plan(']) expect(t.split(`CREATE OR REPLACE FUNCTION app.${f}`).length - 1, f).toBe(1);
    expect(t.match(/ENABLE ALWAYS TRIGGER ledger_account_40_parent_lock/g)?.length, 'the SC5 plant anchor occurs once').toBe(1);
    expect(t).not.toMatch(/ENABLE TRIGGER/i);
  });
  // SC17.1: the working tables hold every tenant's ids, names and sums with no RLS; only their owner may read them.
  it('SC17.1: 0067 grants nothing on its app.p0067_* tables and alters no default privileges', () => {
    const t = migrationText().replace(/--[^\n]*/g, ' ');
    expect(t.match(/GRANT\b[^;]*\bON\b[^;]*p0067_/gi) ?? []).toEqual([]);
    expect(t.match(/CREATE POLICY\b[^;]*p0067_/gi) ?? []).toEqual([]);
    expect(t).not.toMatch(/ALTER DEFAULT PRIVILEGES/i);
  });
});

describe('K8, K11: the catalog after 0067', () => {
  let db: string;
  beforeAll(() => { db = cloneMigrated(); }, 120_000);
  const rows = (sql: string) => must(sql, db).rows;
  const val = (sql: string) => rows(sql)[0]![0]!;
  // Mutants: Expenses missing from base; the investment row left on 5000; a group left a root; the count not re-run.
  it('base: 19 rows (18 today with 0054\'s 3200, plus Expenses; K8\'s "18" miscounts); Expenses 5000 (no parent, expense, debit, key expenses); the groups 5010/6000/7000 under 5000 with the short names', () => {
    expect(val(`SELECT count(*) FROM public.chart_template_account WHERE template_key = 'base'`)).toBe('19');
    expect(rows(`SELECT number, name, coalesce(parent_number, '-'), class, normal_side, coalesce(system_key, '-') FROM public.chart_template_account
      WHERE template_key = 'base' AND (number = '5000' OR system_key IN ('investment_expense', 'deductible_expense', 'living_expense')) ORDER BY number`)).toEqual([
      ['5000', 'Expenses', '-', 'expense', 'debit', 'expenses'],
      ['5010', 'Investment expenses', '5000', 'expense', 'debit', 'investment_expense'],
      ['6000', 'Deductible expenses', '5000', 'expense', 'debit', 'deductible_expense'],
      ['7000', 'Non-deductible expenses', '5000', 'expense', 'debit', 'living_expense'],
    ]);
  });
  // Mutant: a category left on parent '5000' (it would resolve to Expenses and be refused by K4 at seed time).
  it('category rows moved to parent 5010: person 4, trust 6, corporation 19; none of any template left on 5000 but the base groups', () => {
    expect(rows(`SELECT template_key, count(*)::text FROM public.chart_template_account WHERE parent_number = '5010' GROUP BY 1 ORDER BY 1`))
      .toEqual([['corporation', '19'], ['person', '4'], ['trust', '6']]);
    expect(rows(`SELECT template_key, number FROM public.chart_template_account WHERE parent_number = '5000' ORDER BY 1, 2`))
      .toEqual([['base', '5010'], ['base', '6000'], ['base', '7000']]);
  });
  it('corporation\'s label row is 5010 "Operating expenses"; its other labels keep their names; trust + corporation still hold 125 rows', () => {
    expect(rows(`SELECT number, name FROM public.chart_template_account WHERE template_key = 'corporation' AND system_key IS NOT NULL ORDER BY number`))
      .toEqual([['5010', 'Operating expenses'], ['6000', 'Deductible contributions'], ['7000', 'Non-deductible expenses']]);
    expect(val(`SELECT count(*) FROM public.chart_template_account WHERE template_key IN ('trust', 'corporation') AND system_key IS NULL`)).toBe('125'); // 0060's count: the label rows are apart
  });
  // SC17.3: nothing of 0067's working set is committed.
  it('SC17.3: after migrate no app.p0067_* table exists, no trigger is named p0067_probe, and poly_journal has no CREATE on app', () => {
    const names = ['p0067_ent', 'p0067_acct', 'p0067_head', 'p0067_trig', 'p0067_post', 'p0067_probe'];
    expect(rows(`SELECT ${names.map((n) => `coalesce(to_regclass('app.${n}')::text, '-')`).join(', ')}`)[0]).toEqual(names.map(() => '-'));
    expect(val(`SELECT count(*) FROM pg_class WHERE relnamespace = 'app'::regnamespace AND relname LIKE 'p0067%'`)).toBe('0');
    expect(val(`SELECT count(*) FROM pg_trigger WHERE tgname = 'p0067_probe'`)).toBe('0');
    expect(val(`SELECT has_schema_privilege('poly_journal', 'app', 'CREATE')::text`)).toBe('false');
  });
  // K11: no trigger added, dropped or renamed; every one ALWAYS, and the drill list names each.
  it('every ledger_account trigger is ALWAYS and the set equals infra/backup/always-triggers.txt for the table', () => {
    const file = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../infra/backup/always-triggers.txt'), 'utf8');
    const listed = file.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('public.ledger_account:')).map((l) => l.split(':')[1]!.replace(/@\d+$/, '')).sort();
    const live = triggersOf(db);
    expect(live.map(([n]) => n).sort()).toEqual(listed);
    expect(live.filter(([, m]) => m !== 'A')).toEqual([]);
  });
});
