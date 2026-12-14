// POLY-107c: packages/ledger against the real database: postEntry, postEntries (insert order, lock order X4), correctEntry, balances.
// arch-ruling section 2.2 and assertions 11, 11a, 15, 16, 18. Every call takes the caller's transaction from the real withSession.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { open } from './helpers/founder';
import { ID, fail, failOf, ledgerFixture, openSuper, scratchEntity, seedAccounts, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
let L: typeof import('../../packages/ledger/src/index.ts');
const O = ID.owner, M = ID.manager, V = ID.viewer;
let n = 0;
type Acc = { cash: string; sales: string };
const ent = async (owner = O) => { const e = await scratchEntity(f, owner); return { e, a: seedAccounts(f.db, e, String(++n)) }; };
const L2 = (a: Acc, x: string) => [{ accountId: a.cash, currency: 'USD', nativeAmount: x, baseAmount: x }, { accountId: a.sales, currency: 'USD', nativeAmount: `-${x}`, baseAmount: `-${x}` }];
const in3 = (a: Acc) => [
  { accountId: a.cash, currency: 'USD', nativeAmount: '10.0000', baseAmount: '10.0000', memo: 'm1' },
  { accountId: a.sales, currency: 'USD', nativeAmount: '-4.0000', baseAmount: '-4.0000' },
  { accountId: a.sales, currency: 'USD', nativeAmount: '-6.0000', baseAmount: '-6.0000' }];
const one = (sql: string) => must(sql, f.db).rows[0];
const lineRows = (id: string) => must(`SELECT line_no, account_id, currency, native_amount::text, base_amount::text FROM public.journal_line WHERE entry_id = '${id}' ORDER BY line_no`, f.db).rows;
const last = (e: string) => Number(one(`SELECT last_number FROM public.entity_journal_counter WHERE entity_id = '${e}'`)[0]);
const entryCount = (e: string) => Number(one(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`)[0]);
const post = (uid: string, e: string, lines: any[], over: object = {}) => f.tenant(uid, (tx) => L.postEntry(tx, { sourceRef: 'manual', entityId: e, postingDate: '2026-01-15', description: 'p', lines, ...over }));

beforeAll(async () => {
  f = await ledgerFixture();
  L = await import('../../packages/ledger/src/index.ts');
});
afterAll(async () => { await f?.close(); });

describe('postEntry', () => {
  it('returns the posted entry as the contract says and stores lines with line_no 1..n, amounts as given', async () => {
    const { e, a } = await ent();
    const p = await post(O, e, in3(a), { sourceRef: 'manual' });
    expect(p).toMatchObject({ entityId: e, journalNumber: '1', postingDate: '2026-01-15', actorKind: 'user', actorId: O, reversesEntryId: null, replacesEntryId: null });
    expect(typeof p.journalNumber).toBe('string');
    expect(lineRows(p.id)).toEqual([['1', a.cash, 'USD', '10.0000', '10.0000'], ['2', a.sales, 'USD', '-4.0000', '-4.0000'], ['3', a.sales, 'USD', '-6.0000', '-6.0000']]);
    expect(one(`SELECT description, source_ref FROM public.journal_entry WHERE id = '${p.id}'`)).toEqual(['p', 'manual']);
  });
  // The line bound at the database edge (the package's validation is tested in input.test.ts): 500 lines post and commit, 501 are refused by the package.
  it('an entry of 500 lines posts and commits with line_no 1..500 and a zero sum; 501 lines are refused by the package, nothing stored', async () => {
    const { e, a } = await ent();
    const mk = (count: number) => Array.from({ length: count }, (_, i) => ({ accountId: i % 2 === 0 ? a.cash : a.sales, currency: 'USD', nativeAmount: i % 2 === 0 ? '1.0000' : '-1.0000', baseAmount: i % 2 === 0 ? '1.0000' : '-1.0000' }));
    const p = await post(O, e, mk(500));
    expect(one(`SELECT count(*), min(line_no), max(line_no), sum(base_amount)::text FROM public.journal_line WHERE entry_id = '${p.id}'`)).toEqual(['500', '1', '500', '0.0000']);
    await expect(post(O, e, mk(501))).rejects.toMatchObject({ code: 'too_many_lines' });
    expect(entryCount(e)).toBe(1);
  });
  it('a viewer is refused 42501 (the database, not the package) and nothing is stored', async () => {
    const { e, a } = await ent();
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${V}', 'viewer')`, f.db);
    const r = await fail(post(V, e, L2(a, '1.0000')));
    expect(r.code).toBe('42501');
    expect(entryCount(e)).toBe(0);
  });
  it('an account of another entity is refused 23503 and rolls the whole posting back, the number included', async () => {
    const x = await ent(), y = await ent();
    const r = await fail(post(O, x.e, L2(y.a, '1.0000'), { sourceRef: 'import' })); // POLY-216: the 'manual' line guard (23514) would answer before the foreign key
    expect(r.code).toBe('23503');
    expect(entryCount(x.e)).toBe(0);
    expect(last(x.e)).toBe(0);
  });
});

describe('postEntries: insert order and lock order (X4, assertions 11 and 11a)', () => {
  const idOrder = (a: string, b: string) => (a < b ? [a, b] : [b, a]);
  const heapOrder = (ids: string[]) => must(`SELECT entity_id FROM public.journal_entry WHERE id = ANY(ARRAY[${ids.map((i) => `'${i}'`).join(',')}]::uuid[]) ORDER BY ctid`, f.db).rows.map((r) => r[0]);
  // Mutant: the sort removed: entries go in input order.
  it('inserts in ascending entity_id order whatever the input order, and returns in input order', async () => {
    const x = await ent(), y = await ent();
    const [lo, hi] = idOrder(x.e, y.e);
    const acc = (e: string) => (e === x.e ? x.a : y.a);
    for (const input of [[lo, hi], [hi, lo]]) {
      const out = await f.tenant(O, (tx) => L.postEntries(tx, input.map((e) => ({ sourceRef: 'manual', entityId: e, postingDate: '2026-01-15', description: 'b', lines: L2(acc(e), '1.0000') }))));
      expect(out.map((p) => p.entityId), 'returned in input order').toEqual(input);
      expect(heapOrder(out.map((p) => p.id)), `inserted ascending for input ${input === undefined ? '' : 'order'}`).toEqual([lo, hi]);
    }
  });
  // Mutant: the sort removed: opposite orders deadlock (40P01); with it, both commit.
  it('two transactions posting to {A, B} in opposite caller order, repeatedly and concurrently, both commit: no 40P01', async () => {
    const x = await ent(), y = await ent();
    const mk = (first: typeof x, second: typeof x) => f.tenantFresh(O, (tx) => L.postEntries(tx, [first, second].map((q) => ({ sourceRef: 'manual', entityId: q.e, postingDate: '2026-01-15', description: 'c', lines: L2(q.a, '1.0000') }))));
    for (let round = 0; round < 8; round++) {
      const r = await Promise.allSettled([mk(x, y), mk(y, x)]);
      expect(r.map((s) => (s.status === 'rejected' ? String((s.reason as any)?.code ?? s.reason) : 'ok')), `round ${round}`).toEqual(['ok', 'ok']);
    }
    expect(last(x.e)).toBe(16);
    expect(last(y.e)).toBe(16);
    expect(must(`SELECT journal_number FROM public.journal_entry WHERE entity_id = '${x.e}' ORDER BY 1`, f.db).rows.map((r) => Number(r[0]))).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });
  // Mutant: the stamp's role check moved after the counter UPDATE (arch-ruling 11a).
  it('a caller who manages A but not B is refused 42501 over both, in both input orders and with B\'s id below and above A\'s; B\'s counter is never touched', async () => {
    // three entities, sorted by id: A is the middle one, so a B below and a B above it always exist (random draws left the fixture short about one run in eight)
    const three = [await ent(O), await ent(O), await ent(O)].sort((x, y) => (x.e < y.e ? -1 : 1));
    const mgr = three[1]!; // M is seated on A only
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${mgr.e}', '${M}', 'manager')`, f.db);
    const lo = [three[0]!], hi = [three[2]!];
    for (const b of [lo[0]!, hi[0]!]) for (const swap of [false, true]) {
      const before = last(b.e);
      const batch = [{ entityId: mgr.e, a: mgr.a }, { entityId: b.e, a: b.a }];
      if (swap) batch.reverse();
      let refusal = '';
      await f.tenant(M, async (tx) => {
        try { await L.postEntries(tx, batch.map((q) => ({ sourceRef: 'manual', entityId: q.entityId, postingDate: '2026-01-15', description: 'x', lines: L2(q.a, '1.0000') }))); } catch (e: any) { refusal = String(e?.code ?? e?.cause?.code ?? e); }
        // the refused transaction is still open here: a manager of B must post on another connection without waiting
        const o = await open(f.db, { role: 'poly_app', user: O });
        try {
          await o.q(`SET LOCAL lock_timeout = '1s'`);
          const id = (await o.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ('${b.e}', '2026-01-15', 'other', 'manual') RETURNING id`)).rows[0].id;
          await o.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1), ($1, $2, 2, $4, 'USD', -1, -1)`, [id, b.e, b.a.cash, b.a.sales]);
          expect(await o.commit(), 'no lock wait on B (55P03)').toBeNull();
        } finally { await o.end(); }
        throw new Error('abandon');
      }).catch(() => {});
      expect(refusal, `${b.e < mgr.e ? 'B below' : 'B above'} A, swap ${swap}`).toBe('42501');
      expect(last(b.e), 'only the other manager\'s own posting moved B').toBe(before + 1);
      expect(entryCount(mgr.e), 'nothing of A committed').toBe(0);
    }
  });
});

describe('correctEntry (assertion 16)', () => {
  const setup = async () => {
    const { e, a } = await ent();
    const original = await post(O, e, in3(a), { postingDate: '2026-01-10' });
    return { e, a, original };
  };
  const replacement = (a: Acc, date = '2026-02-01') => ({ sourceRef: 'manual' as const, postingDate: date, description: 'fixed', lines: L2(a, '9.0000') });
  it('writes a reversal that is the exact negation (account, currency, line_no, amounts) dated as the original, then the replacement: numbers n+1 and n+2', async () => {
    const { e, a, original } = await setup();
    const r = await f.tenant(O, (tx) => L.correctEntry(tx, original.id, replacement(a)));
    expect(r.reversal).toMatchObject({ entityId: e, journalNumber: '2', postingDate: '2026-01-10', reversesEntryId: original.id, replacesEntryId: null });
    expect(r.replacement).toMatchObject({ entityId: e, journalNumber: '3', postingDate: '2026-02-01', reversesEntryId: null, replacesEntryId: original.id });
    expect(lineRows(r.reversal.id)).toEqual([['1', a.cash, 'USD', '-10.0000', '-10.0000'], ['2', a.sales, 'USD', '4.0000', '4.0000'], ['3', a.sales, 'USD', '6.0000', '6.0000']]);
    expect(lineRows(r.replacement!.id).length).toBe(2);
    expect(one(`SELECT reverses_entry_id, replaces_entry_id FROM public.journal_entry WHERE id = '${r.reversal.id}'`)).toEqual([original.id, '']); // psql prints NULL as an empty field
  });
  it('replacement null writes the reversal only', async () => {
    const { e, original } = await setup();
    const r = await f.tenant(O, (tx) => L.correctEntry(tx, original.id, null));
    expect(r.replacement).toBeNull();
    expect(entryCount(e)).toBe(2);
  });
  // Mutant: reversal and replacement in two transactions, or a non-atomic replacement failure.
  it('a replacement refused by the database (an import replacement of a hand entry: S1, 23514) leaves neither entry and the counter unchanged', async () => {
    const { e, original } = await setup();
    const other = await ent();
    // since POLY-219 0056, X5 refuses an import replacement of a hand entry at its insert (S1), before the foreign key on the other entity's account
    const r = await fail(f.tenant(O, (tx) => L.correctEntry(tx, original.id, { ...replacement(other.a), sourceRef: 'import' })));
    expect(r.code).toBe('23514');
    expect(r.message).toMatch(/^journal entry \S+ does not keep the source of the entry it replaces$/);
    expect(entryCount(e)).toBe(1);
    expect(last(e)).toBe(1);
  });
  it('an unbalanced replacement is refused (unbalanced) and writes nothing', async () => {
    const { e, a, original } = await setup();
    const bad = { postingDate: '2026-02-01', description: 'bad', lines: [L2(a, '9.0000')[0]!, L2(a, '8.0000')[1]!] };
    const r = await failOf(f.tenant(O, (tx) => L.correctEntry(tx, original.id, bad)));
    expect(r?.message ?? '', 'refused').toBeTruthy();
    expect(entryCount(e)).toBe(1);
    expect(last(e)).toBe(1);
  });
  it('a viewer cannot correct: 42501, nothing written', async () => {
    const { e, a, original } = await setup();
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${V}', 'viewer')`, f.db);
    const r = await fail(f.tenant(V, (tx) => L.correctEntry(tx, original.id, replacement(a))));
    expect(r.code).toBe('42501');
    expect(entryCount(e)).toBe(1);
  });
  // Mutant: no unique key on reverses_entry_id, no package check.
  it('a second correction of the same original is refused by the package and, through raw SQL, 23505 on the unique reverses key', async () => {
    const { e, a, original } = await setup();
    await f.tenant(O, (tx) => L.correctEntry(tx, original.id, replacement(a)));
    const ts = await failOf(f.tenant(O, (tx) => L.correctEntry(tx, original.id, replacement(a))));
    expect(ts, 'the package refuses a second correction').not.toBeNull();
    const c = await openSuper(f.db, O);
    try {
      const x = await failOf(c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id) VALUES ($1, '2026-01-10', 'again', $2)`, [e, original.id]));
      expect(x?.code).toBe('23505');
      expect(x?.constraint).toMatch(/reverses/);
    } finally { await c.end(); }
  });
  it('the TypeScript refusal carries the code already_corrected, and is_reversal for a reversal', async () => {
    const { a, original } = await setup();
    const r = await f.tenant(O, (tx) => L.correctEntry(tx, original.id, replacement(a)));
    const err = async (id: string) => { try { await f.tenant(O, (tx) => L.correctEntry(tx, id, null)); return 'none'; } catch (e: any) { return e instanceof L.LedgerInputError ? e.code : `other:${e?.code ?? e}`; } };
    expect(await err(original.id)).toBe('already_corrected');
    expect(await err(r.reversal.id)).toBe('is_reversal');
  });
  // Mutant: the stamp trigger's reversal check removed (only the package refuses).
  it('through raw SQL, naming a reversal as reverses_entry_id or replaces_entry_id is 23514 "a reversal cannot be corrected"', async () => {
    const { e, a, original } = await setup();
    const r = await f.tenant(O, (tx) => L.correctEntry(tx, original.id, replacement(a)));
    for (const col of ['reverses_entry_id', 'replaces_entry_id']) {
      const c = await openSuper(f.db, O);
      try {
        const x = await failOf(c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, ${col}) VALUES ($1, '2026-01-10', 'x', $2)`, [e, r.reversal.id]));
        expect(x, col).toMatchObject({ code: '23514', message: 'a reversal cannot be corrected' });
      } finally { await c.end(); }
    }
  });
  it('correcting a replacement is allowed', async () => {
    const { a, original } = await setup();
    const r = await f.tenant(O, (tx) => L.correctEntry(tx, original.id, replacement(a)));
    const r2 = await f.tenant(O, (tx) => L.correctEntry(tx, r.replacement!.id, replacement(a, '2026-03-01')));
    expect(r2.reversal.reversesEntryId).toBe(r.replacement!.id);
    expect(Number(r2.reversal.journalNumber)).toBe(4);
  });
});

describe('balances: the trial balance is not trivially zero (assertion 18)', () => {
  it('sums base_amount per account up to the as-of date, in SQL, equal to an independent sum; the entity total is zero and the balances are non-zero', async () => {
    const { e, a } = await ent();
    await post(O, e, L2(a, '10.0000'), { postingDate: '2026-01-10' });
    await post(O, e, L2(a, '2.5000'), { postingDate: '2026-02-10' });
    const b = await f.tenant(O, (tx) => L.balances(tx, e, '2026-01-31'));
    const byId = Object.fromEntries(b.map((x) => [x.accountId, x.balance]));
    expect(Number(byId[a.cash])).toBe(10);
    expect(Number(byId[a.sales])).toBe(-10);
    const all = await f.tenant(O, (tx) => L.balances(tx, e, '2026-12-31'));
    expect(all.map((x) => x.balance).sort()).toEqual(['-12.5000', '12.5000']);
    for (const row of all) expect(row.balance).toBe(one(`SELECT coalesce(sum(l.base_amount), 0)::text FROM public.journal_line l JOIN public.journal_entry j ON j.id = l.entry_id WHERE l.account_id = '${row.accountId}' AND j.posting_date <= '2026-12-31'`)[0]);
  });
  it('a viewer reads the balances of their entity; an outsider reads none of another\'s', async () => {
    const { e, a } = await ent();
    await post(O, e, L2(a, '3.0000'));
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${V}', 'viewer')`, f.db);
    expect((await f.tenant(V, (tx) => L.balances(tx, e, '2026-12-31'))).length).toBe(2);
    expect(await f.tenant(ID.outsider, (tx) => L.balances(tx, e, '2026-12-31'))).toEqual([]);
  });
});
