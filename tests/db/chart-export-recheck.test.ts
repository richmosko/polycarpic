// POLY-65f S5: the chain and the export's fingerprint are the same before and after 0049/0050, because they hash account ids, not numbers
// (ruling §3; recheck_export judges only chain links and the head). The web code never runs against a 0048 schema, so the BEFORE is taken at the
// database level on a real chain (a Person at 0048, one entry through the journal's own triggers on the old accounts 11 and 4); the AFTER is the
// real export route and the real recheck route on the migrated database, compared with what was taken before.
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
  const entry = (await t.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'qa before', 'manual') RETURNING id`, [E]))[0].id as string;
  const cash = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${E}' AND number = '11'`);
  const income = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${E}' AND number = '4'`);
  await t.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 100, 100), ($1, $2, 2, $4, 'USD', -100, -100)`, [entry, E, cash, income]);
  await t.commit();
  await t.end();
}, 180_000);

const chainOf = (): string[][] => must(`SELECT journal_number::text, encode(entry_hash, 'hex'), alg_version::text FROM public.journal_chain WHERE entity_id = '${E}' ORDER BY journal_number`, db).rows;
const headOf = (): string[] => must(`SELECT c.head_number::text, encode(l.entry_hash, 'hex'), l.alg_version::text FROM public.entity_journal_counter c JOIN public.journal_chain l ON l.entity_id = c.entity_id AND l.journal_number = c.head_number WHERE c.entity_id = '${E}'`, db).rows[0]!;

describe('S5: the chain and the export fingerprint do not move across 0049/0050', () => {
  it('the chain and its head taken from the database before the migrations equal the chain and the route\'s export header after them, and recheck answers `unchanged`  [red if: the migration rewrites the chain, or recheck reads account numbers]', async () => {
    // BEFORE, at the database level at 0048 (the web code never runs against this schema in a deployment): the chain rows and the counter's head.
    const before = chainOf();
    const head0 = headOf();
    expect(before.length, 'control: a real chain of one entry').toBe(1);
    expect(one(db, `SELECT number FROM public.ledger_account WHERE entity_id = '${E}' AND id = (SELECT account_id FROM public.journal_line WHERE entity_id = '${E}' AND line_no = 2)`), 'control: the old number').toBe('4');
    // 0049 and 0050 in one invocation, as production runs them
    setJournal(dir, full);
    const run = migrateCli(db, dir);
    expect(run.code, run.err + run.out).toBe(0);
    expect(one(db, `SELECT number FROM public.ledger_account WHERE entity_id = '${E}' AND system_key = 'income'`), 'control: the account was renumbered').toBe('4000');
    // AFTER: the same chain, byte for byte, and the real route's header carries the head that was taken before
    expect(chainOf()).toEqual(before);
    expect(headOf()).toEqual(head0);
    const { file } = await exportBytes(E, owner.handle);
    expect(file.header.head).toEqual({ journal_number: head0[0], entry_hash: head0[1], alg_version: Number(head0[2]) });
    // and the check of an export whose head was taken before answers unchanged, through the real route
    const after = await postRecheck(E, owner.handle, { ...file.header, head: { journal_number: head0[0], entry_hash: head0[1], alg_version: Number(head0[2]) } });
    expect(after.status, after.text).toBe(200);
    expect(after.body).toMatchObject({ result: 'unchanged', journal_number: head0[0], code: null });
  }, 180_000);
});
