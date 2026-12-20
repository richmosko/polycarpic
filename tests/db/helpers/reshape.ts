// POLY-243d test seam: five top levels (process/cairn/reviews/POLY-243/ruling.md K1-K12 + addendum 1; security-ruling.md SC1-SC16).
// Expected values come from the ruling, never from the build. Three ways in:
//   - a database at the head of the chain (cloneMigrated / ledgerFixture), which holds 0067 once it is built;
//   - an old-shape world: the chain copied, its journal cut before the `0067_*` tag, a world planted through the tables, then the
//     whole chain run (`at0066`); plants rewrite the copy's 0067 text (`rewrite`), never the real file;
//   - runtime plants: an old function body (0054 postable, 0063 shape, 0061 move plan) re-applied over the migrated one as the
//     superuser and restored in `finally` (`withBody`), so each security case shows its own fault is real before it asserts the fix.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, rewrite, setJournal, type Run } from './api';
import { must } from './pg';
import { HAND_GUARDS_OFF, HAND_GUARDS_ON } from './hand-guards';

export const TAG_PREFIX = '0067_';
export const GROUPS = ['investment_expense', 'deductible_expense', 'living_expense'] as const;
export const ROOT_KEYS = ['assets', 'liabilities', 'equity', 'income', 'expenses'];
/** K7: the old base names, and the short names a row still carrying one takes. Corporation's own names are kept. */
export const OLD_NAME: Record<string, string> = {
  investment_expense: 'Investment and income-producing expenses', deductible_expense: 'Deductible personal and itemized expenses', living_expense: 'Non-deductible living expenses',
};
export const SHORT_NAME: Record<string, string> = { investment_expense: 'Investment expenses', deductible_expense: 'Deductible expenses', living_expense: 'Non-deductible expenses' };
export const CORP_NAME: Record<string, string> = { investment_expense: 'Operating expenses', deductible_expense: 'Deductible contributions', living_expense: 'Non-deductible expenses' };
/** K1: group numbers after. */
export const GROUP_NUMBER: Record<string, string> = { investment_expense: '5010', deductible_expense: '6000', living_expense: '7000' };

/** The tag of 0067 in a migrations folder, or null when the chain does not hold it yet. */
export function tagOf(dir = REAL_MIGRATIONS): string | null {
  const t = (journalOf(dir).entries as { tag: string }[]).map((e) => e.tag).filter((x) => x.startsWith(TAG_PREFIX));
  if (t.length > 1) throw new Error(`the chain holds ${t.length} migrations tagged ${TAG_PREFIX}*`);
  return t[0] ?? null;
}
/** The text of 0067 (fails the test, with a plain message, while the file is not written). */
export function migrationText(dir = REAL_MIGRATIONS): string {
  const tag = tagOf(dir);
  expect(tag, `migration ${TAG_PREFIX}* is in the chain (packages/db/migrations)`).not.toBeNull();
  return readFileSync(join(dir, `${tag}.sql`), 'utf8');
}
/** Exactly one occurrence of `needle` in `text`; a plant that matches 0 or 2 places proves nothing. */
export function replaceOnce(text: string, needle: string | RegExp, by: string, label: string): string {
  const re = typeof needle === 'string' ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : new RegExp(needle.source, needle.flags.includes('g') ? needle.flags : `${needle.flags}g`);
  const n = [...text.matchAll(re)].length;
  expect(n, `plant ${label}: its anchor occurs exactly once in 0067`).toBe(1);
  return text.replace(re, by);
}

/**
 * The CREATE [OR REPLACE] FUNCTION app.<fn>(…) … $fn$; span of a migration file, as CREATE OR REPLACE. Old bodies come from the file the
 * ruling names (0054 postable, 0063 shape, 0061 move plan), so the plant is that body exactly.
 */
export function bodyFrom(file: string, fn: string, dir = REAL_MIGRATIONS): string {
  const name = readdirSync(dir).find((f) => f.startsWith(file) && f.endsWith('.sql'));
  if (!name) throw new Error(`no migration ${file}*`);
  const text = readFileSync(join(dir, name), 'utf8');
  const starts = [...text.matchAll(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION app\\.${fn}\\(`, 'g'))];
  if (starts.length !== 1) throw new Error(`${name} defines app.${fn} ${starts.length} times`);
  const from = starts[0]!.index!;
  const end = text.indexOf('$fn$;', text.indexOf('$fn$', from) + 4);
  if (end < 0) throw new Error(`${name}: app.${fn} has no closing $fn$;`);
  return text.slice(from, end + 5).replace(/^CREATE FUNCTION/, 'CREATE OR REPLACE FUNCTION');
}
/** The live definition of a function (pg_get_functiondef), to restore after a plant. */
// psql -At splits a row on newlines, so the definition travels base64 on one line.
export const liveDef = (db: string, sig: string): string =>
  Buffer.from(must(`SELECT translate(encode(convert_to(pg_get_functiondef('${sig}'::regprocedure), 'UTF8'), 'base64'), E'\\n', '')`, db).rows[0]![0]!, 'base64').toString('utf8');
export const prosrcMd5 = (db: string, sig: string): string => must(`SELECT md5(prosrc) FROM pg_proc WHERE oid = '${sig}'::regprocedure`, db).rows[0]![0]!;
/** Run `fn` with `def` in place of the live body of `sig`, then put the live body back (asserted by its md5). */
export async function withBody<T>(db: string, sig: string, def: string, fn: () => Promise<T>): Promise<T> {
  const live = liveDef(db, sig);
  const md5 = prosrcMd5(db, sig);
  must(def, db);
  try { return await fn(); } finally {
    must(live, db);
    expect(prosrcMd5(db, sig), `${sig} restored after the plant`).toBe(md5);
  }
}
export const SIG = { postable: 'app.journal_line_postable()', shape: 'app.ledger_account_shape()', plan: 'app.ledger_account_move_plan(uuid,uuid,uuid)' } as const;
/** SC13.4's plant: the migrated postable body with `'expenses'` taken out of its key set (the literal must occur once). */
export function postableWithoutExpenses(db: string): string {
  const def = liveDef(db, SIG.postable);
  return replaceOnce(def, /'expenses',\s*|,\s*'expenses'(?=\s*[),\]])/, '', 'SC13.4 expenses out of the postable set');
}

/** K1 for one entity: [system_key, number, parent key] of each root, and the Expenses row's attributes. */
export function rootsOf(db: string, e: string): string[][] {
  return must(`SELECT coalesce(system_key, ''), number FROM public.ledger_account WHERE entity_id = '${e}' AND parent_id IS NULL ORDER BY number COLLATE "C"`, db).rows as string[][];
}
export function expectFiveRoots(db: string, e: string, label = e): void {
  expect(rootsOf(db, e), `${label}: exactly five roots`).toEqual([['assets', '1000'], ['liabilities', '2000'], ['equity', '3000'], ['income', '4000'], ['expenses', '5000']]);
  const x = must(`SELECT number, name, class, normal_side, contra::text, currency, coalesce(tax_tag, '-'), coalesce(nature_class, '-'), coalesce(custodial_account_id::text, '-')
    FROM public.ledger_account WHERE entity_id = '${e}' AND system_key = 'expenses'`, db).rows;
  expect(x, `${label}: the Expenses row (K1)`).toEqual([['5000', 'Expenses', 'expense', 'debit', 'false', 'USD', '-', '-', '-']]);
  const kids = must(`SELECT c.system_key, c.number FROM public.ledger_account c JOIN public.ledger_account p ON p.id = c.parent_id AND p.entity_id = c.entity_id
    WHERE c.entity_id = '${e}' AND p.system_key = 'expenses' ORDER BY c.number COLLATE "C"`, db).rows;
  expect(kids, `${label}: Expenses holds exactly the three groups`).toEqual([['investment_expense', '5010'], ['deductible_expense', '6000'], ['living_expense', '7000']]);
}

/** Byte-level fingerprints of the rows K10 says never change. Chain tables are found by name, so a new one is covered. */
export function untouched(db: string): Record<string, string> {
  const tables = must(`SELECT format('%I.%I', schemaname, tablename) FROM pg_tables WHERE (schemaname, tablename) IN (('public', 'journal_entry'), ('public', 'journal_line'), ('public', 'provider_category_map'), ('public', 'tax_tag'))
    OR (schemaname IN ('public', 'app') AND tablename LIKE '%chain%') ORDER BY 1`, db).rows.map((r) => r[0]!);
  const out: Record<string, string> = {};
  for (const t of tables) out[t] = must(`SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') FROM ${t} x`, db).rows[0]![0]!;
  out['sums'] = must(`SELECT coalesce(md5(string_agg(account_id || '=' || s || '/' || n, '|' ORDER BY account_id)), '') FROM (SELECT account_id::text, sum(base_amount)::text s, count(*)::text n FROM public.journal_line GROUP BY 1) q`, db).rows[0]![0]!;
  return out;
}
export type Snap = Map<string, { number: string; parent: string; name: string; tag: string; cls: string; key: string; entity: string }>;
export function snapshot(db: string): Snap {
  const m: Snap = new Map();
  for (const [id, number, parent, name, tag, cls, key, entity] of must(`SELECT id, number, coalesce(parent_id::text, ''), name, coalesce(tax_tag, ''), class, coalesce(system_key, ''), entity_id FROM public.ledger_account`, db).rows)
    m.set(id!, { number: number!, parent: parent!, name: name!, tag: tag!, cls: cls!, key: key!, entity: entity! });
  return m;
}
export const triggersOf = (db: string, table = 'public.ledger_account'): string[][] =>
  must(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = '${table}'::regclass AND NOT tgisinternal ORDER BY 1`, db).rows as string[][];

// ---- the old-shape world ---------------------------------------------------------------------------------------------------------
export const U = '00000000-0000-4000-8000-000000243001';
/** One entity per type and template: [label, type key, classification, chart_template]. */
export const KINDS: [string, string, string | null, string | null][] = [
  ['person', 'person', 'individual', null], ['household', 'household', 'parent_joint_filers', null], ['trust', 'trust', 'trust_grantor', null],
  ['corporation', 'business', 'business_c_corp', null], ['holding', 'holding', null, null], ['bare', 'business', 'business_c_corp', 'bare'],
];
export type OldWorld = {
  db: string; dir: string; tag: string | null; full: unknown;
  e: Record<string, string>;
  /** Planted ids in the person: a tagged category under the investment group with a child, the 7990 row, its untagged child and grandchild, and two entries. */
  ids: Record<string, string>;
  run: (env?: Record<string, string>) => Run;
};
const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;
const lit = (v: string | null) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);

/**
 * A database at the last migration before 0067, with: one live entity per type and template (KINDS), a user-renamed group in the trust,
 * a 7990 Uncategorized expenses row with an untagged child and grandchild in the person, posted lines on a category under the investment
 * group and (guard off for the one statement) on the 7990 child. `after` is extra planted SQL (superuser) for a plant run.
 * While 0067 is not written, `run` migrates nothing new and the K checks fail on the data, not on a missing file.
 */
export function at0066(after = ''): OldWorld {
  const dir = mkdtempSync(join(tmpdir(), 'poly243-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tag = tagOf(dir);
  const db = freshDb();
  setJournal(dir, { ...full, entries: full.entries.filter((x: { tag: string }) => !tag || x.tag < tag) });
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  const e: Record<string, string> = {};
  KINDS.forEach(([k], i) => { e[k] = `00000000-0000-4000-8000-0000002431${String(i).padStart(2, '0')}`; });
  const ins = KINDS.map(([k, type, cls, tpl]) => `INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id, chart_template)
    VALUES ('${e[k]}', (SELECT id FROM public.entity_type WHERE system_key = '${type}'), 'QA 243 ${k}', ${lit(cls)}, '${U}', ${lit(tpl)});`).join('\n');
  must(`INSERT INTO public."user" (id, name, email) VALUES ('${U}', 'Seed Owner', 'seed.owner243@qa.test');
BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${U}', true); UPDATE public."user" SET two_factor_enabled = true WHERE id = '${U}'; COMMIT;
BEGIN; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
${ins}
COMMIT;`, db);
  const P = e.person!;
  const key = (ent: string, k: string) => one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${ent}' AND system_key = '${k}'`);
  const ids: Record<string, string> = {};
  // A user-renamed group: K7 keeps it.
  must(`UPDATE public.ledger_account SET name = 'QA gifts and giving' WHERE id = '${key(e.trust!, 'deductible_expense')}'`, db);
  ids.trustRenamed = key(e.trust!, 'deductible_expense');
  // A tagged category with a tagged child under the investment group (numbers from the old block 5050..5950 and 1..49).
  const inv = key(P, 'investment_expense');
  const top = Number(one(db, `SELECT coalesce(max(number::int), 5000) FROM public.ledger_account WHERE entity_id = '${P}' AND parent_id = '${inv}' AND number ~ '^[0-9]{4}$'`));
  ids.cat = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag) VALUES ('${P}', '${top + 50}', 'QA advisory', 'expense', 'debit', 'USD', '${inv}', 'investment_expense') RETURNING id`);
  ids.catChild = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, tax_tag) VALUES ('${P}', '${top + 51}', 'QA advisory child', 'expense', 'debit', 'USD', '${ids.cat}', 'investment_expense') RETURNING id`);
  // 7990 and its untagged descendants, as 0050 left them on old data (planted past the shape guard, which refuses adds under legacy).
  const living = key(P, 'living_expense');
  const bypass = (sql: string) => one(db, `BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_30_shape; ${sql};
    ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_30_shape; COMMIT;`);
  ids.legacy = bypass(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, system_key) VALUES ('${P}', '7990', 'Uncategorized expenses', 'expense', 'debit', 'USD', '${living}', 'legacy_expenses') RETURNING id`);
  ids.legacyChild = bypass(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${P}', '7990-001', 'Old groceries', 'expense', 'debit', 'USD', '${ids.legacy}') RETURNING id`);
  ids.legacyGrand = bypass(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id) VALUES ('${P}', '7990-001-001', 'Old snacks', 'expense', 'debit', 'USD', '${ids.legacyChild}') RETURNING id`);
  // Posted lines: one entry on the category, one on the 7990 child (the postable and hand-entry guards off for that transaction only, as old data was written).
  const susp = key(P, 'suspense');
  // The guards go off and on in their own statements, outside the entry's transaction: ALTER TABLE refuses while the entry's deferred
  // trigger events are pending (55006).
  const entry = (acc: string, desc: string, guardOff: boolean) => {
    if (guardOff) must(`ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_12_postable; ${HAND_GUARDS_OFF};`, db);
    try {
      return one(db, `BEGIN;
    INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${U}', NULL, 'session');
    WITH en AS (INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ('${P}', '2026-01-15', '${desc}', 'manual') RETURNING id),
    l1 AS (INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) SELECT id, '${P}', 1, '${acc}', 'USD', 40, 40 FROM en),
    l2 AS (INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) SELECT id, '${P}', 2, '${susp}', 'USD', -40, -40 FROM en)
    SELECT id FROM en;
    COMMIT;`);
    } finally {
      if (guardOff) must(`ALTER TABLE public.journal_line ENABLE ALWAYS TRIGGER journal_line_12_postable; ${HAND_GUARDS_ON};`, db);
    }
  };
  ids.entryCat = entry(ids.cat, 'qa 243 on a category', false);
  ids.entryLegacy = entry(ids.legacyChild, 'qa 243 on 7990-001', true);
  if (after) must(after, db);
  expect(triggersOf(db).filter(([, m]) => m !== 'A' && m !== 'O'), 'the world leaves no trigger off').toEqual([]);
  setJournal(dir, full);
  return { db, dir, tag, full, e, ids, run: (env = {}) => migrateCli(db, dir, [], env) };
}
/** A plant run: the copy's 0067 rewritten by `edit` (the real file is never touched). */
export function plantMigration(w: OldWorld, edit: (sql: string) => string): void {
  expect(w.tag, 'migration 0067 is in the chain').not.toBeNull();
  const p = join(w.dir, `${w.tag}.sql`);
  expect(existsSync(p)).toBe(true);
  rewrite(w.dir, w.tag!, edit(readFileSync(p, 'utf8')));
}
/** The error line of a failed migrate run (stderr and stdout). */
export const runText = (r: Run): string => `${r.err}\n${r.out}`;
