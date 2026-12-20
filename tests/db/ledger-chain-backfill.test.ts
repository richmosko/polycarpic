// POLY-109c: migration 0042 over a ledger that already holds entries (architect-ruling.md §4.4, addendum 1; seceng H31, R1, R7; lead O7).
// The chain is migrated to 0040 through the real runner, entries are planted as superuser, then 0041 and 0042 run. A test on an empty ledger
// alone would pass a backfill that reads nothing (§14.7, §14.16).
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal, tableExists } from './helpers/api';
import { must } from './helpers/pg';
import { openSuper } from './helpers/ledger';
import { acct, plantCategory } from './helpers/chart';
import { chainOf, expectedChain, headOf, seedHex } from './helpers/chain';

const U = '00000000-0000-4000-8000-000000109101';
const L1 = '00000000-0000-4000-8000-000000109111';
const L2 = '00000000-0000-4000-8000-000000109112';
const L3 = '00000000-0000-4000-8000-000000109113';
const GONE = '00000000-0000-4000-8000-000000109114';
const CASH = '00000000-0000-4000-8000-000000109121';
const SALES = '00000000-0000-4000-8000-000000109122';
const id = (n: number) => `00000000-0000-4000-8000-0000001092${String(n).padStart(2, '0')}`;

type Planted = { id: string; entity: string; number: number; lines?: string[]; description?: string; reverses?: string; replaces?: string };
const pair = (x: string) => [x, x.startsWith('-') ? x.slice(1) : `-${x}`];
/** Two entities with entries: L1 holds a correction (a reversal and a replacement), L2 a description that is not NFC. L3 has none. */
const LEDGER: Planted[] = [
  { id: id(1), entity: L1, number: 1 }, { id: id(2), entity: L1, number: 2, lines: ['5.0000', '-5.0000'] },
  { id: id(3), entity: L1, number: 3, reverses: id(1), lines: ['-1.0000', '1.0000'] }, { id: id(4), entity: L1, number: 4, replaces: id(1), lines: pair('3.0000') },
  { id: id(5), entity: L2, number: 1, description: 'Café' }, { id: id(6), entity: L2, number: 2 },
];

function plant(db: string, entries: Planted[], counters: Record<string, number>): void {
  const entity = (e: string, name: string) => `INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES
    ('${e}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), '${name}', 'business_c_corp', '${U}');`;
  must(`BEGIN; SET LOCAL session_replication_role = replica;
    INSERT INTO public."user" (id, name, email, second_step_at) VALUES ('${U}', 'Seed Owner', 'chain.owner@qa.test', now());
    ${entity(L1, 'Live One')} ${entity(L2, 'Live Two')} ${entity(L3, 'Empty')} ${entity(GONE, 'Gone')}
    -- POLY-209: every live Business's founder holds owner, as the product seats them; 0060 re-checks it
    INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${L1}', '${U}', 'owner'), ('${L2}', '${U}', 'owner'), ('${L3}', '${U}', 'owner') ON CONFLICT DO NOTHING;
    UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${GONE}';
    COMMIT;`, db);
  const tables = ['public.journal_entry', 'public.journal_line', 'public.entity_journal_counter'];
  const restore = must(`SELECT format('ALTER TABLE %s %s TRIGGER %I;', t.tgrelid::regclass, CASE t.tgenabled WHEN 'A' THEN 'ENABLE ALWAYS' ELSE 'ENABLE' END, t.tgname)
    FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = ANY (ARRAY[${tables.map((t) => `'${t}'::regclass`).join(', ')}])`, db).rows.map((r) => r[0]).join('\n');
  must(`BEGIN; ${tables.map((t) => `ALTER TABLE ${t} DISABLE TRIGGER USER;`).join(' ')} SET LOCAL session_replication_role = replica;
    ${entries.map((x) => `INSERT INTO public.journal_entry (id, entity_id, journal_number, posting_date, description, actor_kind, actor_id, reverses_entry_id, replaces_entry_id, created_txid)
      VALUES ('${x.id}', '${x.entity}', ${x.number}, '2026-02-0${x.number}', '${x.description ?? `entry ${x.number}`}', 'user', '${U}', ${x.reverses ? `'${x.reverses}'` : 'NULL'}, ${x.replaces ? `'${x.replaces}'` : 'NULL'}, pg_current_xact_id());
      ${(x.lines ?? pair('1.0000')).map((amount, i) => `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount)
        VALUES ('${x.id}', '${x.entity}', ${i + 1}, '${i % 2 ? SALES : CASH}', 'USD', ${amount}, ${amount});`).join('\n')}`).join('\n')}
    ${Object.entries(counters).map(([e, n]) => `UPDATE public.entity_journal_counter SET last_number = ${n} WHERE entity_id = '${e}';`).join('\n')}
    SET LOCAL session_replication_role = origin;
    ${restore}
    COMMIT;`, db);
}
const COUNTERS = { [L1]: 4, [L2]: 2 };

/** A database at 0040 holding the planted ledger. `mutate` rewrites a copy of 0042; `before` is SQL run on the database before the last two. */
function at0040(o: { entries?: Planted[]; counters?: Record<string, number>; mutate?: (sql: string) => string; before?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'poly109-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const rules = full.entries.map((e: { tag: string }) => e.tag).find((t: string) => t.startsWith('0042_'));
  expect(rules, 'the chain has 0042').toBeTruthy();
  const db = freshDb();
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag.slice(0, 4) <= '0040') });
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  plant(db, o.entries ?? LEDGER, o.counters ?? COUNTERS);
  if (o.before) must(o.before, db);
  if (o.mutate) {
    const file = join(dir, `${rules}.sql`);
    const was = readFileSync(file, 'utf8');
    const now = o.mutate(was);
    expect(now, 'the mutant must change 0042').not.toBe(was);
    writeFileSync(file, now);
  }
  // POLY-243: the run stops before 0067, whose postconditions refuse this planted world (SC16: a tombstone that keeps its accounts); 0067 over such a world is chart-reshape-migration's.
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0067') });
  const r = migrateCli(db, dir);
  return { db, code: r.code, text: r.err + r.out };
}

/** What the migration must have removed again. Empty when it cleaned up. */
function leftovers(db: string): string[] {
  const out: string[] = [];
  if (tableExists(db, 'app.chain_backfill')) out.push('app.chain_backfill exists');
  for (const [p] of must(`SELECT policyname FROM pg_policies WHERE tablename = 'entity' AND 'poly_journal' = ANY (roles)`, db).rows) out.push(`policy ${p} on entity`);
  for (const [c] of must(`SELECT attname FROM pg_attribute WHERE attrelid = 'public.entity'::regclass AND attnum > 0 AND NOT attisdropped AND has_column_privilege('poly_journal', 'public.entity', attname, 'SELECT')`, db).rows) out.push(`poly_journal reads entity.${c}`);
  if (must(`SELECT has_schema_privilege('poly_journal', 'app', 'CREATE') OR has_schema_privilege('poly_verify', 'app', 'CREATE')`, db).rows[0][0] === 't') out.push('CREATE on app left');
  return out;
}

describe('a populated ledger is chained by the migration', () => {
  let m: ReturnType<typeof at0040>;
  beforeAll(() => { m = at0040(); });
  it('the run succeeds', () => { expect(m.code, m.text).toBe(0); });
  it('every entry is linked in number order from the seed, with the reference hashes; the head is the last link', () => {
    for (const e of [L1, L2]) {
      const want = expectedChain(m.db, e, LEDGER.filter((x) => x.entity === e).map((x) => x.id), 1); // 0042's backfill writes version 1; 0058 rewrites nothing
      expect(chainOf(m.db, e), e).toEqual(want);
      expect(headOf(m.db, e)).toEqual({ lastNumber: want.length, headNumber: want.length, headHash: want.at(-1)!.entryHash });
    }
  });
  it('text posted before the chain keeps its bytes', () => {
    expect(must(`SELECT encode(convert_to(description, 'UTF8'), 'hex') FROM public.journal_entry WHERE id = '${id(5)}'`, m.db).rows[0]![0]).toBe(Buffer.from('Café').toString('hex'));
  });
  it('an entity with no entry, and a tombstoned one, are seeded; head_hash is NOT NULL', () => {
    for (const e of [L3, GONE]) expect(headOf(m.db, e), e).toEqual({ lastNumber: 0, headNumber: 0, headHash: seedHex(e) });
    expect(must(`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'entity_journal_counter' AND column_name = 'head_hash'`, m.db).rows).toEqual([['NO']]);
  });
  it('the verifier says ok for every live entity', () => {
    for (const [e, n] of [[L1, 4], [L2, 2], [L3, 0]] as const) {
      expect(must(`SELECT verdict, entries FROM app.verify_chain('${e}')`, m.db).rows, e).toEqual([['ok', String(n)]]);
    }
  });
  it('the temporary table, trigger, policy and grant are gone', () => { expect(leftovers(m.db)).toEqual([]); });
  it('the next posting links onto the backfilled head', async () => {
    // POLY-65 P1: only an account that takes postings can carry the line, so the two legs are Suspense and a planted category (planted before the transaction opens: the entity's write counter is row-locked once it does)
    const accounts = [{ id: acct(m.db, L1, 'suspense').id }, { id: plantCategory(m.db, L1, 'income', 'qa chain', 'ordinary_income') }];
    const c = await openSuper(m.db, U);
    let next = '';
    try {
      next = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-03-01', 'after', 'manual') RETURNING id`, [L1]))[0].id as string;
      await c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1), ($1, $2, 2, $4, 'USD', -1, -1)`, [next, L1, accounts[0]!.id, accounts[1]!.id]);
      await c.commit();
    } finally { await c.end(); }
    expect(chainOf(m.db, L1).map((x) => x.entryId)).toEqual([id(1), id(2), id(3), id(4), next]);
    expect(chainOf(m.db, L1)).toEqual(expectedChain(m.db, L1, [id(1), id(2), id(3), id(4), next], [1, 1, 1, 1, 2])); // POLY-223: the next posting is version 2
  });
});

describe('an empty ledger migrates', () => {
  it('entities with no entry: no link, every counter seeded', () => {
    const m = at0040({ entries: [], counters: {} });
    expect(m.code, m.text).toBe(0);
    expect(must('SELECT count(*) FROM public.journal_chain', m.db).rows[0]![0]).toBe('0');
    expect(headOf(m.db, L1)).toEqual({ lastNumber: 0, headNumber: 0, headHash: seedHex(L1) });
    expect(leftovers(m.db)).toEqual([]);
  });
});

/** The run failed with this error, and nothing of 0041 or 0042 was applied (all pending migrations share one transaction). */
function aborted(m: ReturnType<typeof at0040>, code: string, message: string): void {
  expect(m.code, m.text).not.toBe(0);
  expect(m.text).toContain(message);
  expect(m.text).toContain(code);
  expect(tableExists(m.db, 'public.journal_chain'), 'journal_chain was applied').toBe(false);
}

describe('an inconsistent ledger aborts the migration (H31)', () => {
  const INCONSISTENT = (check: string) => `chain backfill: the ledger is not consistent (${check})`;
  const CASES: [string, { entries: Planted[]; counters: Record<string, number> }, string][] = [
    ['an unbalanced entry', { entries: [{ id: id(1), entity: L1, number: 1, lines: ['2.0000', '-1.0000'] }], counters: { [L1]: 1 } }, 'lines'],
    ['an entry with one line summing to zero', { entries: [{ id: id(1), entity: L1, number: 1, lines: ['1.0000'] }], counters: { [L1]: 1 } }, 'lines'],
    ['a gap in the numbers', { entries: [{ id: id(1), entity: L1, number: 1 }, { id: id(2), entity: L1, number: 3 }], counters: { [L1]: 3 } }, 'numbering'],
    ['a counter ahead of the entries', { entries: [{ id: id(1), entity: L1, number: 1 }], counters: { [L1]: 2 } }, 'counter'],
  ];
  for (const [label, ledger, check] of CASES) {
    it(`${label}: "${INCONSISTENT(check)}"`, () => { aborted(at0040(ledger), '23514', INCONSISTENT(check)); });
  }
  // Addendum 1: with the entries unreadable the counters still say N, so the consistency check fires first.
  it('a reader that sees no entries (journal_entry_journal_select dropped): the (counter) text', () => {
    const m = at0040({ before: `DROP POLICY journal_entry_journal_select ON public.journal_entry` });
    expect(must(`SELECT count(*) FROM pg_policies WHERE policyname = 'journal_entry_journal_select'`, m.db).rows[0]![0]).toBe('0');
    aborted(m, '23514', INCONSISTENT('counter'));
  });
});

// R1 and R7: each guard of the file's end is shown firing, on a copy of 0042 with one statement changed.
describe('the postcondition and the cleanup assertion fire (R1, R7)', () => {
  const cut = (re: RegExp) => (sql: string) => sql.replace(re, 'SELECT 1;');
  const COVER = 'chain backfill: the chain does not cover the ledger';
  it("journal_chain_journal_select never created: the written links cannot be read back, and the postcondition aborts", () => {
    aborted(at0040({ mutate: cut(/CREATE POLICY journal_chain_journal_select\b[^;]*;/) }), '23514', COVER);
  });
  it('the backfill trigger disabled: nothing is chained, and the postcondition aborts', () => {
    aborted(at0040({ mutate: (sql) => sql.replace(/(GRANT SELECT \(id, purged_at\) ON public\.entity TO poly_journal;)/, 'ALTER TABLE app.chain_backfill DISABLE TRIGGER chain_backfill_50_chain;--> statement-breakpoint\n$1') }), '23514', COVER);
  });
  it('app.chain_backfill left behind: "chain backfill: cleanup incomplete"', () => {
    aborted(at0040({ mutate: cut(/DROP TABLE app\.chain_backfill;/) }), 'P0001', 'chain backfill: cleanup incomplete');
  });
  it('the ledger tables are locked before the first check reads them (§4.4 step 1)', () => {
    const file = readdirSync(REAL_MIGRATIONS).find((n) => /^0042_.*\.sql$/.test(n))!;
    const sql = readFileSync(join(REAL_MIGRATIONS, file), 'utf8');
    const lock = sql.search(/LOCK TABLE public\.journal_entry, public\.journal_line IN SHARE ROW EXCLUSIVE MODE/);
    expect(lock).toBeGreaterThan(-1);
    expect(sql.indexOf('chain backfill: the ledger is not consistent')).toBeGreaterThan(lock);
  });
});
