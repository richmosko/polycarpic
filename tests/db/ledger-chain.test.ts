// POLY-109c: the chain written at commit and its head on the counter (architect-ruling.md §2, §4; seceng H6, H8–H11). Expected hashes come
// from the test-only reference encoder (§14.1): "a chain row exists" alone would pass a chain fired before the lines.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, addLine, expectRefused, fail, failOf, ledgerFixture, openSuper, postEntry, runAs, scratchEntity, seedAccounts, type LedgerFx, type Tx } from './helpers/ledger';
import { chainOf, expectedChain, headOf, seedHex, tamper, triggerStates } from './helpers/chain';
import { count } from './helpers/posting';

let f: LedgerFx;
const O = ID.owner;
let seq = 0;
type Accounts = { cash: string; sales: string };
/** A fresh Business owned by O with two accounts: nothing chained yet. */
async function fresh() { const e = await scratchEntity(f, O); return { e, a: seedAccounts(f.db, e, String(++seq)) }; }
const pair = (a: Accounts, amount = '2.0000') => [{ account: a.cash, amount }, { account: a.sales, amount: `-${amount}` }];
const post = (e: string, a: Accounts, description = 'qa') => f.tenant(O, (tx) => postEntry(f, tx, e, pair(a), { description }));

/** A reversal of `original` and a replacement of it, both in the caller's transaction: two entries, numbered in insert order. */
async function correction(tx: Tx, e: string, a: Accounts, original: string): Promise<[string, string]> {
  // POLY-216: a reversal carries no marker, its replacement keeps the original's (S1)
  const entry = async (column: 'reverses_entry_id' | 'replaces_entry_id', lines: [string, string][]) => {
    const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, ${column}, source_ref) VALUES ($1, '2026-01-16', 'corr', $2, $3) RETURNING id`, [e, original, column === 'replaces_entry_id' ? 'manual' : null]))[0].id as string;
    let n = 0;
    for (const [account, amount] of lines) {
      await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, e, ++n, account, amount]);
    }
    return id;
  };
  return [await entry('reverses_entry_id', [[a.cash, '-2.0000'], [a.sales, '2.0000']]), await entry('replaces_entry_id', [[a.cash, '3.0000'], [a.sales, '-3.0000']])];
}

beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('the chain is written at commit, and the head is on the counter', () => {
  // Mutant: the counter is created with no head, a NULL hash, or a hash that is not the seed.
  it('a new entity has head_number 0 and head_hash = its seed', async () => {
    const { e } = await fresh();
    expect(headOf(f.db, e)).toEqual({ lastNumber: 0, headNumber: 0, headHash: seedHex(e) });
  });
  // Mutants: no chain trigger; a chain fired before the lines (the hash would cover no line); a field out of order; a head not moved.
  it('a posting commits one chain row, number 1, linked to the seed, hashing the stored entry and lines; the head is that link', async () => {
    const { e, a } = await fresh();
    const id = await post(e, a, 'first');
    const want = expectedChain(f.db, e, [id]);
    expect(chainOf(f.db, e)).toEqual(want);
    expect(headOf(f.db, e)).toEqual({ lastNumber: 1, headNumber: 1, headHash: want[0]!.entryHash });
  });
  // Mutant: prev_hash always the seed, or taken from another entity's chain.
  it('each next posting links to the one before it, per entity', async () => {
    const x = await fresh();
    const y = await fresh();
    const x1 = await post(x.e, x.a);
    const y1 = await post(y.e, y.a);
    const x2 = await post(x.e, x.a, 'second');
    expect(chainOf(f.db, x.e)).toEqual(expectedChain(f.db, x.e, [x1, x2]));
    expect(chainOf(f.db, y.e)).toEqual(expectedChain(f.db, y.e, [y1]));
  });
  // Mutant: a non-deferred chain trigger (the row would exist before the lines are in).
  it('inside the posting transaction, after the lines, there is no chain row yet; after commit there is one', async () => {
    const { e, a } = await fresh();
    const seen = await f.tenant(O, async (tx) => {
      await postEntry(f, tx, e, pair(a));
      return (await f.q(tx, `SELECT count(*)::int AS n FROM public.journal_chain WHERE entity_id = $1`, [e]))[0].n as number;
    });
    expect(seen).toBe(0);
    expect(chainOf(f.db, e)).toHaveLength(1);
  });
  // Mutant: two entries of one transaction chained in the wrong order, or both onto the same previous link.
  it('a correction (two entries in one transaction) chains both, in number order', async () => {
    const { e, a } = await fresh();
    const original = await post(e, a);
    const [rev, rep] = await f.tenant(O, (tx) => correction(tx, e, a, original));
    expect(chainOf(f.db, e)).toEqual(expectedChain(f.db, e, [original, rev, rep]));
    expect(headOf(f.db, e)).toMatchObject({ lastNumber: 3, headNumber: 3 });
  });
  // Mutant: the hash is stored on the entry (an UPDATE), against the append-only rule.
  it('journal_entry has no hash column: the chain lives in journal_chain only', () => {
    const cols = must(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'journal_entry' ORDER BY 1`, f.db).rows.map((r) => r[0]);
    expect(cols.filter((c) => /hash|chain/.test(c!))).toEqual([]);
    expect(chainOf(f.db, f.S.entity)).toEqual([]);
  });
});

const UUID = '[0-9a-f-]{36}';
const re = (text: string) => new RegExp(`^${text.replace('%', UUID)}$`);

// H5, ruling §4.1: six refusals, each fired alone, and the two single steps that must pass. Every statement runs as poly_journal (the only
// role the counter's statement trigger lets through) in a transaction that is rolled back.
describe('the counter guard: the head moves forward by one, with its hash, never past the last number', () => {
  let e: string;
  const HASH = `decode(repeat('ab', 32), 'hex')`;
  const asJournal = (...sets: string[]) => runAs(f.db, null,
    `BEGIN; SET LOCAL ROLE poly_journal;\n${sets.map((x) => `UPDATE public.entity_journal_counter SET ${x} WHERE entity_id = '${e}';`).join('\n')}\nROLLBACK;`);
  beforeAll(async () => { const x = await fresh(); e = x.e; await post(x.e, x.a); await post(x.e, x.a); });

  it('positive: last_number alone by one, then head_number alone by one with a new hash', () => {
    const r = asJournal('last_number = last_number + 1', `head_number = head_number + 1, head_hash = ${HASH}`);
    expect(r.ok, r.err).toBe(true);
  });
  const REFUSED: [string, string[], string][] = [
    ['last_number by two', ['last_number = last_number + 2'], 'journal counter moves by one'],
    ['head_number by two', [`head_number = head_number + 2, head_hash = ${HASH}`], 'journal chain head moves by one'],
    ['head_number back by one', [`head_number = head_number - 1, head_hash = ${HASH}`], 'journal chain head moves by one'],
    ['head_hash alone', [`head_hash = ${HASH}`], 'journal chain head hash moves with its number'],
    ['head_number with the same hash', ['last_number = last_number + 1', 'head_number = head_number + 1'], 'journal chain head hash moves with its number'],
    ['the head past the last number', [`head_number = head_number + 1, head_hash = ${HASH}`], 'journal chain head is past the last number'],
    ['both numbers at once', [`last_number = last_number + 1, head_number = head_number + 1, head_hash = ${HASH}`], 'journal counter moves by one'],
    ['neither number', ['last_number = last_number'], 'journal counter moves by one'],
  ];
  for (const [label, sets, text] of REFUSED) it(`${label}: 42501 "${text}"`, () => { expectRefused(asJournal(...sets), '42501', text, label); });

  // §4.1 rule 1 is reachable only while head_hash is NULL (the backfill). The NULL is planted in the rolled-back transaction itself.
  it('a NULL head_hash can only become the seed, with nothing else moved: 42501 "journal chain seed is fixed" otherwise', () => {
    const plant = (set: string) => runAs(f.db, null, `BEGIN;
      ALTER TABLE public.entity_journal_counter ALTER COLUMN head_hash DROP NOT NULL;
      ALTER TABLE public.entity_journal_counter DISABLE TRIGGER USER;
      UPDATE public.entity_journal_counter SET head_hash = NULL WHERE entity_id = '${e}';
      ALTER TABLE public.entity_journal_counter ENABLE ALWAYS TRIGGER entity_journal_counter_05_refuse, ENABLE ALWAYS TRIGGER entity_journal_counter_90_append_only;
      SET LOCAL ROLE poly_journal;
      UPDATE public.entity_journal_counter SET ${set} WHERE entity_id = '${e}';
      ROLLBACK;`);
    const SEED = `decode('${seedHex(e)}', 'hex')`;
    const ok = plant(`head_hash = ${SEED}`);
    expect(ok.ok, ok.err).toBe(true);
    expectRefused(plant(`head_hash = ${HASH}`), '42501', 'journal chain seed is fixed', 'another hash');
    expectRefused(plant(`head_hash = ${SEED}, last_number = last_number + 1`), '42501', 'journal chain seed is fixed', 'a number moved too');
  });

  // H6: no caller supplies a head. Each run makes an entity with its triggers off, so it has no counter, and rolls everything back.
  it('poly_journal can create a counter only at 0 with the seed; poly_app cannot create one at all', async () => {
    const id = '00000000-0000-4000-8000-000000109001';
    const insert = (last: number, head: number, hash: string) => runAs(f.db, null, `BEGIN; ALTER TABLE public.entity DISABLE TRIGGER USER;
      -- POLY-209: bare keeps this fixture's chart as before 0060
      INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id, chart_template)
        VALUES ('${id}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'qa-chain-bare', 'business_c_corp', '${O}', 'bare');
      SET LOCAL ROLE poly_journal;
      INSERT INTO public.entity_journal_counter (entity_id, last_number, head_number, head_hash) VALUES ('${id}', ${last}, ${head}, ${hash}); ROLLBACK;`);
    const SEED = `decode('${seedHex(id)}', 'hex')`;
    const ok = insert(0, 0, SEED);
    expect(ok.ok, ok.err).toBe(true);
    const RLS = 'new row violates row-level security policy for table "entity_journal_counter"';
    expectRefused(insert(0, 0, HASH), '42501', RLS, 'another hash');
    expectRefused(insert(0, 0, `decode('${seedHex(e)}', 'hex')`), '42501', RLS, "another entity's seed");
    expectRefused(insert(1, 0, SEED), '42501', RLS, 'last_number 1');
    expectRefused(insert(1, 1, SEED), '42501', RLS, 'head_number 1');
    const r = await fail(f.tenant(O, (tx) => f.q(tx, `INSERT INTO public.entity_journal_counter (entity_id, head_number, head_hash) VALUES ($1, 0, ${SEED})`, [id])));
    expect([r.code, r.message]).toEqual(['42501', 'permission denied for table entity_journal_counter']);
  });
});

// H30, ruling §6: the head the export will carry, read under the caller's own row-level security.
describe('head(tx, entityId)', () => {
  const headFor = async (uid: string, entity: string) => {
    const ledger = await import('../../packages/ledger/src/index.ts') as any;
    return f.tenant(uid, (tx) => ledger.head(tx, entity));
  };
  it('null for an entity with no posted entry', async () => {
    expect(await headFor(O, (await fresh()).e)).toBeNull();
  });
  it('the last link, as text number, 64 hex hash and version; it is the head the verifier accepts', async () => {
    const { e, a } = await fresh();
    await post(e, a);
    await post(e, a, 'second');
    const last = chainOf(f.db, e).at(-1)!;
    const got = await headFor(O, e);
    expect(got).toEqual({ journalNumber: '2', entryHash: last.entryHash, algVersion: 2 }); // POLY-223: every row from the cut-over on is version 2
    expect(got.entryHash).toMatch(/^[0-9a-f]{64}$/);
    expect(headOf(f.db, e).headHash).toBe(got.entryHash);
    expect(must(`SELECT verdict FROM app.verify_chain('${e}')`, f.db).rows).toEqual([['ok']]);
  });
  // §14.12: a non-member of a real, posted entity and an unknown id are the same null.
  it('a viewer reads it; a non-member of that entity and an unknown id get the identical null', async () => {
    const a = seedAccounts(f.db, f.S.entity, `h${++seq}`);
    await f.tenant(O, (tx) => postEntry(f, tx, f.S.entity, pair(a)));
    const seen = await headFor(ID.viewer, f.S.entity);
    expect(seen).toEqual(await headFor(O, f.S.entity));
    expect(seen).not.toBeNull();
    const outsider = await headFor(ID.outsider, f.S.entity);
    expect(outsider).toBeNull();
    expect(await headFor(ID.outsider, '00000000-0000-4000-8000-0000000109ee')).toStrictEqual(outsider);
  });
});

// H9, H10, H11: one link per entry, in number order, under the counter lock; a refused posting leaves nothing.
describe('app.chain_entry(): order, one link, and nothing left by a refused posting', () => {
  const state = (e: string) => ({ chain: chainOf(f.db, e), head: headOf(f.db, e) });
  /** Superuser transaction with O's marker: one balanced entry, not yet committed. */
  const openEntry = async (e: string, a: Accounts) => {
    const c = await openSuper(f.db, O);
    const id = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-03-01', 'n', 'manual') RETURNING id`, [e]))[0].id as string;
    await c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 2, 2), ($1, $2, 2, $4, 'USD', -2, -2)`, [id, e, a.cash, a.sales]);
    return { c, id };
  };

  it('a head moved by a superuser: the next posting is 23514 "out of chain order" and commits nothing', async () => {
    const { e, a } = await fresh();
    await post(e, a);
    const states = triggerStates(f.db);
    tamper(f.db, `UPDATE public.entity_journal_counter SET head_number = head_number + 1 WHERE entity_id = '${e}'`);
    expect(triggerStates(f.db)).toEqual(states);
    expect(headOf(f.db, e)).toMatchObject({ lastNumber: 1, headNumber: 2 });
    const before = state(e);
    const r = await fail(post(e, a));
    expect(r.code, r.message).toBe('23514');
    expect(r.message).toMatch(re('journal entry % is out of chain order'));
    expect(state(e)).toEqual(before);
  });
  it('an entry that already has a chain row: 23505 "is already chained"', async () => {
    const { e, a } = await fresh();
    const { c, id } = await openEntry(e, a);
    try {
      await c.q(`INSERT INTO public.journal_chain (entity_id, journal_number, entry_id, prev_hash, entry_hash, alg_version) VALUES ($1, 99, $2, decode(repeat('00', 32), 'hex'), decode(repeat('11', 32), 'hex'), 2)`, [e, id]);
      expect(await c.q(`SELECT journal_number FROM public.journal_chain WHERE entry_id = $1`, [id])).toHaveLength(1);
      const r = await failOf(c.commit());
      expect([r?.code, r?.message]).toEqual(['23505', `journal entry ${id} is already chained`]);
    } finally { await c.end(); }
    expect(chainOf(f.db, e)).toEqual([]);
  });
  // addendum 6(a): past chain_entry's own check (a superuser write), the keys refuse, by name: one link per entry, one per number.
  it('a second chain row for one entry, and a repeated number, are refused by the keys: 23505 duplicate key', async () => {
    const { e, a } = await fresh();
    const first = await post(e, a);
    const second = await post(e, a, 'second');
    const before = chainOf(f.db, e);
    expect(before).toHaveLength(2);
    const row = (entry: string, n: number) => `INSERT INTO public.journal_chain (entity_id, journal_number, entry_id, prev_hash, entry_hash, alg_version)
      VALUES ('${e}', ${n}, '${entry}', decode(repeat('00', 32), 'hex'), decode(repeat('11', 32), 'hex'), 2)`;
    // second's own link removed, behind the guards and rolled back, so the number is the only thing left to collide on
    const freed = (sql: string) => `BEGIN; ALTER TABLE public.journal_chain DISABLE TRIGGER USER; DELETE FROM public.journal_chain WHERE entry_id = '${second}'; ${sql}; ROLLBACK;`;
    expectRefused(runAs(f.db, null, row(first, 99)), '23505', 'duplicate key value violates unique constraint "journal_chain_pkey"', 'one entry, a second number');
    expectRefused(runAs(f.db, null, freed(row(second, 1))), '23505', 'duplicate key value violates unique constraint "journal_chain_entity_number_key"', 'another entry, a taken number');
    const ok = runAs(f.db, null, freed(row(second, 2)));
    expect(ok.ok, ok.err).toBe(true);
    expect(chainOf(f.db, e)).toEqual(before);
  });
  it('an entity with no counter row: P0002, and the entry does not commit', async () => {
    const { e, a } = await fresh();
    const { c } = await openEntry(e, a);
    try {
      await c.q('ALTER TABLE public.entity_journal_counter DISABLE TRIGGER USER');
      expect(await c.q('DELETE FROM public.entity_journal_counter WHERE entity_id = $1 RETURNING entity_id', [e])).toHaveLength(1);
      const r = await failOf(c.commit());
      expect([r?.code, r?.message]).toEqual(['P0002', `no journal counter for entity ${e}`]);
    } finally { await c.end(); }
    expect(count(f.db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`)).toBe(0);
  });

  const BROKEN: [string, (a: Accounts) => { account: string; amount: string }[], string][] = [
    ['an unbalanced entry', (a) => [{ account: a.cash, amount: '2.0000' }, { account: a.sales, amount: '-1.0000' }], 'journal entry % is not balanced'],
    ['an entry with one line', (a) => [{ account: a.cash, amount: '2.0000' }], 'journal entry % has fewer than two lines'],
  ];
  for (const [label, lines, text] of BROKEN) {
    it(`${label}: the balance text, no chain row, no head move; the next posting takes the number`, async () => {
      const { e, a } = await fresh();
      await post(e, a);
      const before = state(e);
      const r = await fail(f.tenant(O, (tx) => postEntry(f, tx, e, lines(a))));
      expect(r.code, r.message).toBe('23514');
      expect(r.message).toMatch(re(text));
      expect(state(e)).toEqual(before);
      await post(e, a, 'after');
      expect(chainOf(f.db, e).map((x) => x.number)).toEqual([1, 2]);
    });
  }
  it('a reversal that does not mirror: refused, and no chain row or head move', async () => {
    const { e, a } = await fresh();
    const original = await post(e, a);
    const before = state(e);
    const r = await fail(f.tenant(O, async (tx) => {
      const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id) VALUES ($1, '2026-01-16', 'bad', $2) RETURNING id`, [e, original]))[0].id as string;
      await addLine(f, tx, e, id, { account: a.cash, amount: '-1.0000' }, 1);
      await addLine(f, tx, e, id, { account: a.sales, amount: '1.0000' }, 2);
    }));
    expect(r.message).toMatch(new RegExp(`^journal entry ${UUID} does not mirror ${original}$`));
    expect(state(e)).toEqual(before);
  });
  it('eight postings at once on one entity chain 1..8, each onto the one before', async () => {
    const { e, a } = await fresh();
    const ids = await Promise.all(Array.from({ length: 8 }, () => f.tenantFresh(O, (tx) => postEntry(f, tx, e, pair(a)))));
    const stored = chainOf(f.db, e);
    expect(stored.map((x) => x.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...stored.map((x) => x.entryId)].sort()).toEqual([...ids].sort());
    expect(stored).toEqual(expectedChain(f.db, e, stored.map((x) => x.entryId)));
  });
});

// H12, ruling §4.3, R2. journal_line_10_open_entry admits a line in the entry's own transaction, so only the same-transaction cases reach
// the new guard: a line from another transaction gets "is posted" and would pass a build with no guard at all (§14.5).
describe('the late-line guard: no line joins a chained entry', () => {
  const CHAINED = (id: string) => `journal entry ${id} is chained`;

  it('after SET CONSTRAINTS ALL IMMEDIATE, a further line is 42501 "is chained", and nothing commits', async () => {
    const { e, a } = await fresh();
    let id = '';
    const r = await fail(f.tenant(O, async (tx) => {
      id = await postEntry(f, tx, e, pair(a));
      await f.q(tx, 'SET CONSTRAINTS ALL IMMEDIATE');
      expect((await f.q(tx, 'SELECT count(*)::int AS n FROM public.journal_chain WHERE entry_id = $1', [id]))[0].n).toBe(1);
      await addLine(f, tx, e, id, { account: a.cash, amount: '1.0000' }, 3);
    }));
    expect([r.code, r.message]).toEqual(['42501', CHAINED(id)]);
    expect(chainOf(f.db, e)).toEqual([]);
    expect(count(f.db, `SELECT count(*) FROM public.journal_line WHERE entity_id = '${e}'`)).toBe(0);
  });
  it('the chain fired right after the entry insert: its first line is 42501 "is chained", and nothing commits', async () => {
    const { e, a } = await fresh();
    let id = '';
    const r = await fail(f.tenant(O, async (tx) => {
      id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'late', 'manual') RETURNING id`, [e]))[0].id as string;
      await f.q(tx, 'SET CONSTRAINTS public.journal_entry_50_chain IMMEDIATE');
      await addLine(f, tx, e, id, { account: a.cash, amount: '1.0000' }, 1);
    }));
    expect([r.code, r.message]).toEqual(['42501', CHAINED(id)]);
    expect(chainOf(f.db, e)).toEqual([]);
    expect(count(f.db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`)).toBe(0);
  });
  // H12(e): Postgres un-marks events fired in an aborted subtransaction, so the commit fires the chain again over every line.
  it('chain fired inside a savepoint that is rolled back, then more lines: the committed hash covers all four', async () => {
    const { e, a } = await fresh();
    const id = await f.tenant(O, async (tx) => {
      const x = await postEntry(f, tx, e, pair(a));
      await f.q(tx, 'SAVEPOINT s');
      await f.q(tx, 'SET CONSTRAINTS ALL IMMEDIATE');
      await f.q(tx, 'ROLLBACK TO SAVEPOINT s');
      await addLine(f, tx, e, x, { account: a.cash, amount: '1.0000' }, 3);
      await addLine(f, tx, e, x, { account: a.sales, amount: '-1.0000' }, 4);
      return x;
    });
    expect(count(f.db, `SELECT count(*) FROM public.journal_line WHERE entry_id = '${id}'`)).toBe(4);
    expect(chainOf(f.db, e)).toEqual(expectedChain(f.db, e, [id]));
  });
  it("a viewer on a chained entry gets journal_line's RLS text from the earlier guard", async () => {
    const acct = seedAccounts(f.db, f.S.entity, `v${++seq}`);
    const id = await f.tenant(O, (tx) => postEntry(f, tx, f.S.entity, pair(acct)));
    const r = await fail(f.tenant(ID.viewer, (tx) => addLine(f, tx, f.S.entity, id, { account: acct.cash, amount: '1.0000' }, 3)));
    expect([r.code, r.message]).toEqual(['42501', 'new row violates row-level security policy for table "journal_line"']);
  });
  // R2: a lookup by entry_id alone would answer "is chained" for another entity's entry, an oracle _10 was built to close.
  it('a manager of one entity naming another entity\'s chained entry gets the foreign key (23503), never "is chained"', async () => {
    const mine = await fresh();
    const theirs = await scratchEntity(f, ID.outsider);
    const their = seedAccounts(f.db, theirs, `t${++seq}`);
    const id = await f.tenant(ID.outsider, (tx) => postEntry(f, tx, theirs, pair(their)));
    expect(chainOf(f.db, theirs).map((x) => x.entryId)).toEqual([id]);
    const r = await fail(f.tenant(O, (tx) => addLine(f, tx, mine.e, id, { account: mine.a.cash, amount: '1.0000' }, 3)));
    expect([r.code, r.constraint]).toEqual(['23503', 'journal_line_entry_fk']);
  });
  it('catalog: the chain trigger is deferred and the guard is a BEFORE INSERT row trigger, both ENABLE ALWAYS and on their ruled names', () => {
    const t = must(`SELECT tgname, tgrelid::regclass::text, tgfoid::regproc::text, tgenabled, tgdeferrable::text, tginitdeferred::text, (tgtype & 1)::text, (tgtype & 2)::text, (tgtype & 4)::text
      FROM pg_trigger WHERE tgname IN ('journal_line_15_chain_guard', 'journal_entry_50_chain') ORDER BY tgname`, f.db).rows;
    expect(t).toEqual([
      ['journal_entry_50_chain', 'journal_entry', 'app.chain_entry', 'A', 'true', 'true', '1', '0', '4'],
      ['journal_line_15_chain_guard', 'journal_line', 'app.journal_line_chain_guard', 'A', 'false', 'false', '1', '2', '4'],
    ]);
  });
});
