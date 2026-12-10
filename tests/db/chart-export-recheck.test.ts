// POLY-65f S5: an export taken through the real route BEFORE 0049 and 0050 is rechecked AFTER them and answers `unchanged`. The chain hashes
// account ids, not numbers, and recheck_export judges only the chain links and the head (ruling §3), so renumbering must not move the answer.
// A synthetic hash does not count (S5): the file is the route's own bytes. The world is a Person at 0048 with one posted entry on the old
// accounts 11 (cash) and 4 (income); then the two migrations run in one invocation; then the file's header is rechecked through the route.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';
import { openSuper } from './helpers/ledger';
import { exportBytes, postRecheck } from './helpers/export';
import { connect, disconnect, signedIn } from './helpers/web-api';

const E = '00000000-0000-4000-8000-000000065101';
const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;

let db: string;
let dir: string;
let full: ReturnType<typeof journalOf>;
let owner: { id: string; handle: string };
afterAll(() => disconnect());

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'poly65-export-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  full = journalOf(dir);
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0049') });
  db = freshDb();
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  connect(db);
  owner = signedIn(db);
  // A Person owned by the signed-in user: the entity trigger seeds the old chart; the entry goes through the journal's own triggers (chain on).
  const c = await openSuper(db, owner.id);
  await c.q(`INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id) VALUES ($1, (SELECT id FROM public.entity_type WHERE system_key = 'person'), 'Export Person', 'individual', $2)`, [E, owner.id]);
  await c.commit();
  await c.end();
  const t = await openSuper(db, owner.id);
  const entry = (await t.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description) VALUES ($1, '2026-01-15', 'qa before') RETURNING id`, [E]))[0].id as string;
  const cash = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${E}' AND number = '11'`);
  const income = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${E}' AND number = '4'`);
  await t.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 100, 100), ($1, $2, 2, $4, 'USD', -100, -100)`, [entry, E, cash, income]);
  await t.commit();
  await t.end();
}, 180_000);

describe('S5: an export taken before 0049/0050 is unchanged after them', () => {
  it('the route exports the chain; the migrations run; the same header is rechecked as `unchanged` with the same journal number  [red if: recheck reads account numbers, or the migration touches the chain]', async () => {
    const { file } = await exportBytes(E, owner.handle);
    const head = file.header.head;
    expect(head, 'the export carries a chain head (a real entry was posted)').not.toBeNull();
    // the numbers the export saw are the OLD ones (control: the file really predates the renumbering)
    const accountRows = file.tables.get('public.ledger_account')!;
    const col = accountRows.columns.indexOf('number');
    expect(accountRows.rows.map((r) => r[col])).toContain('4');
    // 0049 and 0050 in one invocation, as production runs them
    setJournal(dir, full);
    const run = migrateCli(db, dir);
    expect(run.code, run.err + run.out).toBe(0);
    expect(one(db, `SELECT number FROM public.ledger_account WHERE entity_id = '${E}' AND system_key = 'income'`), 'control: the account was renumbered').toBe('4000');
    const after = await postRecheck(E, owner.handle, file.header);
    expect(after.status, after.text).toBe(200);
    expect(after.body).toMatchObject({ result: 'unchanged', journal_number: head!.journal_number, code: null });
  }, 180_000);
});
