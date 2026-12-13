// POLY-107c slice 3: forced actor (C-23, A-5), role check before the counter lock (X8), the composite same-entity keys (G2),
// and the guard that a line can only join an entry in the entry's own transaction (security-conditions section 2).
// Refusals assert the SQLSTATE and message. The marker kind of a signed-in session is 'session' in this tree (0015, 0017), not 'web'.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { open } from './helpers/founder';
import { ID, expectRefused, fail, failOf, ledgerFixture, openSuper, postEntry, addLine, runAs, scratchEntity, seedAccounts, type LedgerFx } from './helpers/ledger';

let f: LedgerFx;
const M = ID.manager, V = ID.viewer, X = ID.outsider, O = ID.owner;
let AE: { cash: string; sales: string }; // accounts of E
let AF: { cash: string; sales: string }; // accounts of F
const acc = () => { AE ??= seedAccounts(f.db, f.S.entity, 'r'); AF ??= seedAccounts(f.db, f.S.otherEntity, 'r'); return { AE, AF }; };
const one = (sql: string) => must(sql, f.db).rows[0];
const NO_ACTOR = 'journal entries need a signed-in user';
const RLS = 'new row violates row-level security policy for table "journal_entry"';
const counter = (e: string) => Number(one(`SELECT last_number FROM public.entity_journal_counter WHERE entity_id = '${e}'`)[0]);
const entry = (e: string) => `INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ('${e}', '2026-02-01', 'r', 'manual') RETURNING id`;
// 'import' only where a foreign key is pinned: the 'manual' line guard (23514) answers before it; the entry is never committed there
const entryImport = (e: string) => entry(e).replace("'manual'", "'import'");

beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

describe('forced actor (C-23, A-5)', () => {
  it('a manager posting through poly_app is stored as actor_kind user, actor_id the signed-in user', async () => {
    const { AE: a } = acc();
    const id = await f.tenant(M, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]));
    expect(one(`SELECT actor_kind, actor_id FROM public.journal_entry WHERE id = '${id}'`)).toEqual(['user', M]);
  });
  // Mutants: DEFAULT instead of a trigger; coalesce(NEW.actor_id, ...): both keep the supplied value.
  it('a role holding the columns (superuser) that supplies actor_kind system and another user is overwritten: stored user / the marker\'s user', async () => {
    acc();
    const c = await openSuper(f.db, M);
    try {
      const id = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, actor_kind, actor_id, source_ref) VALUES ($1, '2026-02-01', 'r', 'system', $2, 'manual') RETURNING id`, [f.S.entity, V]))[0].id;
      const r = await c.q('SELECT actor_kind, actor_id FROM public.journal_entry WHERE id = $1', [id]);
      expect(r[0]).toEqual({ actor_kind: 'user', actor_id: M });
    } finally { await c.end(); }
  });
  it('poly_app supplying actor_kind, actor_id, journal_number or created_txid is refused by the missing column grant: 42501 permission denied', async () => {
    acc();
    for (const col of ['actor_kind', 'actor_id', 'journal_number', 'created_txid']) {
      const val = col === 'actor_kind' ? `'system'` : col === 'actor_id' ? `'${V}'::uuid` : col === 'journal_number' ? '999' : 'pg_current_xact_id()';
      const r = await fail(f.tenant(M, (tx) => f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, ${col}) VALUES ($1, '2026-02-01', 'r', ${val})`, [f.S.entity])));
      expect(r.code, col).toBe('42501');
      expect(r.message, col).toBe('permission denied for table journal_entry');
    }
  });
  it('no marker: refused 42501 "no user in context"', async () => {
    acc();
    const c = await openSuper(f.db, null);
    try { const r = await failOf(c.q(entry(f.S.entity))); expect(r).toMatchObject({ code: '42501', message: 'no user in context' }); } finally { await c.end(); }
  });
  // Mutant: the stamp accepts any marker kind.
  it('a marker of kind signup, auth or system:<job> is refused in this loop: 42501 "journal entries need a signed-in user"', async () => {
    acc();
    for (const kind of ['signup', 'auth', 'system:nightly']) {
      const c = await openSuper(f.db, M, kind, undefined, f.S.entity);
      try { expect(await failOf(c.q(entry(f.S.entity))), kind).toMatchObject({ code: '42501', message: NO_ACTOR }); } finally { await c.end(); }
    }
  });
  // Mutant: the stamp reads app.actor (settable by every role).
  it('app.actor set to system by poly_app is ignored: the stored actor is still user / the caller', async () => {
    const { AE: a } = acc();
    const id = await f.tenant(M, async (tx) => {
      await f.q(tx, `SELECT set_config('app.actor', 'system', true)`);
      return postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]);
    });
    expect(one(`SELECT actor_kind, actor_id FROM public.journal_entry WHERE id = '${id}'`)).toEqual(['user', M]);
  });
});

describe('who may post: the role check and where it runs (X8, security-conditions section 5)', () => {
  it('a viewer and an outsider are refused with the RLS text, 42501, and nothing is stored', async () => {
    acc();
    for (const [who, uid] of [['viewer', V], ['outsider', X]] as const) {
      const r = await fail(f.tenant(uid, (tx) => f.q(tx, entry(f.S.entity))));
      expect(r.code, who).toBe('42501');
      expect(r.message, who).toBe(RLS);
    }
  });
  it('a manager of E posting into F is refused with the same RLS text (the two paths cannot be told apart)', async () => {
    const r = await fail(f.tenant(M, (tx) => f.q(tx, entry(f.S.otherEntity))));
    expect(r).toMatchObject({ code: '42501', message: RLS });
  });
  // An aborted transaction releases its locks, so a refused insert cannot be seen holding the counter. The order is visible the other way round:
  // a viewer who is refused must be refused at once, not queued behind a manager's open posting. Mutant: the role check after the counter UPDATE (55P03 here).
  it('a viewer is refused at once while a manager holds the counter lock: 42501, not a wait (lock_timeout 1s)', async () => {
    const m = await open(f.db, { role: 'poly_app', user: M });
    try {
      await m.q(entry(f.S.entity)); // the manager's open posting holds E's counter row
      const v = await open(f.db, { role: 'poly_app', user: V });
      try {
        await v.q(`SET LOCAL lock_timeout = '1s'`);
        expect(await failOf(v.q(entry(f.S.entity)))).toMatchObject({ code: '42501', message: RLS });
      } finally { await v.end(); }
    } finally { await m.end(); }
  });
  // The role check moved after the counter UPDATE is covered by the test above; this one asserts the other side: no lock is left behind.
  it('a viewer\'s refused insert, its transaction left open, does not block a manager posting on E (lock_timeout 1s, no 55P03)', async () => {
    const { AE: a } = acc();
    const v = await open(f.db, { role: 'poly_app', user: V });
    try {
      const x = await failOf(v.q(entry(f.S.entity)));
      expect(x).toMatchObject({ code: '42501', message: RLS });
      const m = await open(f.db, { role: 'poly_app', user: M });
      try {
        await m.q(`SET LOCAL lock_timeout = '1s'`);
        const id = (await m.q(entry(f.S.entity))).rows[0].id;
        await m.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1), ($1, $2, 2, $4, 'USD', -1, -1)`, [id, f.S.entity, a.cash, a.sales]);
        expect(await m.commit()).toBeNull();
      } finally { await m.end(); }
    } finally { await v.end(); }
  });
  // Mutant: the trigger has its own membership join (the stub is not consulted), or the check follows the counter UPDATE.
  it('the check is app.has_role itself: with has_role stubbed to false in a rolled-back transaction, a real manager is refused, and the counter is neither moved nor locked', async () => {
    const { AE: a } = acc();
    const before = counter(f.S.entity);
    const c = await openSuper(f.db, M);
    try {
      await c.q(`CREATE OR REPLACE FUNCTION app.has_role(uuid, text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT false $$`);
      expect(await failOf(c.q(entry(f.S.entity)))).toMatchObject({ code: '42501', message: RLS });
      const m = await open(f.db, { role: 'poly_app', user: M });
      try {
        await m.q(`SET LOCAL lock_timeout = '1s'`);
        const id = (await m.q(entry(f.S.entity))).rows[0].id;
        await m.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 2, 2), ($1, $2, 2, $4, 'USD', -2, -2)`, [id, f.S.entity, a.cash, a.sales]);
        expect(await m.commit()).toBeNull();
      } finally { await m.end(); }
    } finally { await c.end(); }
    expect(counter(f.S.entity)).toBe(before + 1); // only the manager's own posting moved it
  });
});

describe('journal_line\'s own INSERT policy: only it can refuse (line-policy cover, lead e9f4e7ab)', () => {
  const LINE_RLS = 'new row violates row-level security policy for table "journal_line"';
  // The account and the open entry already exist, in this transaction, so neither the account policy, the entry policy nor the open-entry guard can be what refuses.
  // The user is manager while the entry is made and is then demoted (or unseated) inside the same transaction, before the line is inserted as poly_app.
  async function lineAs(uid: string, demote: string, role: 'poly_app' | null) {
    const { AE: a } = acc();
    const c = await openSuper(f.db, uid);
    try {
      if (uid === X) await c.q(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ($1, $2, 'manager')`, [f.S.entity, uid]);
      else await c.q(`UPDATE public.membership SET role = 'manager' WHERE entity_id = $1 AND user_id = $2`, [f.S.entity, uid]);
      const id = (await c.q(entry(f.S.entity)))[0].id;
      await c.q(demote, [f.S.entity, uid]);
      if (role) await c.q(`SET LOCAL ROLE ${role}`);
      return await failOf(c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, f.S.entity, a.cash]));
    } finally { await c.end(); }
  }
  // Mutant: journal_line's INSERT policy widened to WITH CHECK (true): both cases insert the line.
  it('a viewer (demoted after making the entry) inserting a line on an existing account and open entry: 42501 with journal_line\'s RLS text', async () => {
    expect(await lineAs(V, `UPDATE public.membership SET role = 'viewer' WHERE entity_id = $1 AND user_id = $2`, 'poly_app')).toMatchObject({ code: '42501', message: LINE_RLS });
  });
  it('an outsider (unseated after making the entry) inserting a line: 42501 with journal_line\'s RLS text', async () => {
    expect(await lineAs(X, `DELETE FROM public.membership WHERE entity_id = $1 AND user_id = $2`, 'poly_app')).toMatchObject({ code: '42501', message: LINE_RLS });
  });
  it('positive: the same flow for a manager who stays manager inserts the line', async () => {
    expect(await lineAs(M, `SELECT $1::uuid, $2::uuid`, 'poly_app')).toBeNull();
  });
});

describe('the composite same-entity keys (G2): one test per key, each with a positive case', () => {
  const fkNames = () => must(`SELECT conname FROM pg_constraint WHERE contype = 'f' AND conrelid IN ('public.journal_line'::regclass, 'public.journal_entry'::regclass) ORDER BY 1`, f.db).rows.map((r) => r[0]);
  it('journal_line carries an FK on (entity_id, account_id) and one on (entity_id, entry_id); journal_entry two self-references on (entity_id, ...); the three composite keys with a nullable member are MATCH SIMPLE and entity_id is NOT NULL (arch-ruling 13c, af5c9195)', () => {
    const d = (rel: string) => must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE contype = 'f' AND conrelid = '${rel}'::regclass ORDER BY 1`, f.db).rows.map((r) => r[0]);
    const line = d('public.journal_line').join('\n');
    expect(line).toMatch(/FOREIGN KEY \(entity_id, account_id\) REFERENCES (public\.)?ledger_account\(entity_id, id\)/);
    expect(line).toMatch(/FOREIGN KEY \(entity_id, entry_id\) REFERENCES (public\.)?journal_entry\(entity_id, id\)/);
    const ent = d('public.journal_entry').join('\n');
    expect(ent).toMatch(/FOREIGN KEY \(entity_id, reverses_entry_id\) REFERENCES (public\.)?journal_entry\(entity_id, id\)/);
    expect(ent).toMatch(/FOREIGN KEY \(entity_id, replaces_entry_id\) REFERENCES (public\.)?journal_entry\(entity_id, id\)/);
    expect(ent + d('public.ledger_account').join('\n')).not.toMatch(/MATCH FULL/);
    const m = must(`SELECT conrelid::regclass::text, pg_get_constraintdef(oid), confmatchtype FROM pg_constraint WHERE contype = 'f' AND conrelid IN ('public.ledger_account'::regclass, 'public.journal_entry'::regclass)
      AND (pg_get_constraintdef(oid) ~ 'FOREIGN KEY \\(entity_id, (parent_id|reverses_entry_id|replaces_entry_id)\\)')`, f.db).rows;
    expect(m.length, 'the three keys with a nullable member').toBe(3);
    for (const r of m) expect(r[2], r[1]).toBe('s');
    for (const [t, c] of [['journal_entry', 'entity_id'], ['ledger_account', 'entity_id'], ['journal_line', 'entity_id']] as const)
      expect(must(`SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.${t}'::regclass AND attname = '${c}'`, f.db).rows[0][0], `${t}.${c} NOT NULL`).toBe('t');
    expect(fkNames().length).toBeGreaterThanOrEqual(6);
  });
  it('no foreign key into or out of a journal table cascades, sets null or sets default (0.6)', () => {
    const r = must(`SELECT conname FROM pg_constraint WHERE contype = 'f' AND (confdeltype NOT IN ('a', 'r') OR confupdtype NOT IN ('a', 'r'))
      AND (conrelid IN ('public.journal_line'::regclass, 'public.journal_entry'::regclass, 'public.ledger_account'::regclass, 'public.entity_journal_counter'::regclass)
        OR confrelid IN ('public.journal_line'::regclass, 'public.journal_entry'::regclass, 'public.ledger_account'::regclass, 'public.entity_journal_counter'::regclass))`, f.db).rows;
    expect(r).toEqual([]);
  });
  // Mutant: FK on account_id alone.
  it('(a) a line on E\'s entry naming an account of F is refused: 23503 on the account key', async () => {
    const { AF: b } = acc();
    const c = await openSuper(f.db, M);
    try {
      const id = (await c.q(entryImport(f.S.entity)))[0].id;
      const r = await failOf(c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, f.S.entity, b.cash]));
      expect(r?.code).toBe('23503');
      expect(r?.constraint).toMatch(/account/);
    } finally { await c.end(); }
  });
  // Mutant: FK on entry_id alone: the line's entity label may differ from its entry's.
  // The caller owns both E and a scratch entity G, so the open-entry trigger (F1) lets the line through to the key, and only the key can refuse.
  // Mutant: FK on entry_id alone (the line's entity label may then differ from its entry's): the line commits.
  it('(b) a line labelled G, on G\'s own account, attached to E\'s entry, by a caller who owns both: 23503 on the entry key', async () => {
    const g = await scratchEntity(f, O);
    const ag = seedAccounts(f.db, g, 'kb');
    const c = await openSuper(f.db, O);
    try {
      const id = (await c.q(entry(f.S.entity)))[0].id;
      const r = await failOf(c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, g, ag.cash]));
      expect(r?.code).toBe('23503');
      expect(r?.constraint).toBe('journal_line_entry_fk');
    } finally { await c.end(); }
  });
  it('(b) with the caller managing E only, the same line is refused earlier by the trigger with the journal_line RLS text (F1)', async () => {
    const { AF: b } = acc();
    const c = await openSuper(f.db, M);
    try {
      const id = (await c.q(entry(f.S.entity)))[0].id;
      expect(await failOf(c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, f.S.otherEntity, b.cash])))
        .toMatchObject({ code: '42501', message: 'new row violates row-level security policy for table "journal_line"' });
    } finally { await c.end(); }
  });
  it('positive: same entity for line, entry and account passes the statement', async () => {
    const { AE: a } = acc();
    const c = await openSuper(f.db, M);
    try {
      const id = (await c.q(entry(f.S.entity)))[0].id;
      expect(await failOf(c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', 1, 1)`, [id, f.S.entity, a.cash]))).toBeNull();
    } finally { await c.end(); }
  });
  // Mutant: a nullable composite FK under MATCH SIMPLE, or the single-column self reference.
  it('reverses_entry_id and replaces_entry_id naming an entry of another entity are refused: 23503', async () => {
    const { AE: a } = acc();
    const original = await f.tenant(M, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]));
    for (const col of ['reverses_entry_id', 'replaces_entry_id']) {
      const c = await openSuper(f.db, X);
      try {
        const r = await failOf(c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, ${col}, source_ref) VALUES ($1, '2026-02-01', 'x', $2, ${col === 'replaces_entry_id' ? "'manual'" : 'NULL'})`, [f.S.otherEntity, original]));
        expect(r?.code, col).toBe('23503');
        expect(r?.constraint, col).toMatch(new RegExp(col.replace('_entry_id', '')));
      } finally { await c.end(); }
    }
  });
  // F2 (security-review @ 154b1b5e): the stamp's reversal check must not read other entities. Today a manager of E naming a REVERSAL of F gets 23514
  // "a reversal cannot be corrected" (an F entry that is not a reversal gets 23503), which tells E's manager what kind of entry an F id is.
  // Mutant: the entity condition removed from the check -> 23514 here.
  it('a manager of E naming a reversal of F as reverses_entry_id or replaces_entry_id gets 23503, the same as for any other F entry (not 23514)', async () => {
    const { AE: a } = acc();
    const original = await f.tenant(M, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '1.0000' }, { account: a.sales, amount: '-1.0000' }]));
    const reversal = await f.tenant(M, async (tx) => {
      const id = (await f.q(tx, `INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id) VALUES ($1, '2026-01-15', 'rev', $2) RETURNING id`, [f.S.entity, original]))[0].id as string;
      await addLine(f, tx, f.S.entity, id, { account: a.cash, amount: '-1.0000' }, 1);
      await addLine(f, tx, f.S.entity, id, { account: a.sales, amount: '1.0000' }, 2);
      return id;
    });
    for (const col of ['reverses_entry_id', 'replaces_entry_id']) {
      const c = await openSuper(f.db, X);
      try {
        const r = await failOf(c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, ${col}, source_ref) VALUES ($1, '2026-02-01', 'x', $2, ${col === 'replaces_entry_id' ? "'manual'" : 'NULL'})`, [f.S.otherEntity, reversal]));
        expect(r?.code, col).toBe('23503');
        expect(r?.constraint, col).toMatch(new RegExp(col.replace('_entry_id', '')));
      } finally { await c.end(); }
    }
    // the same-entity refusal stays: a manager of F naming F's reversal gets 23514
    const own = await openSuper(f.db, M);
    try {
      expect(await failOf(own.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, reverses_entry_id) VALUES ($1, '2026-02-01', 'x', $2)`, [f.S.entity, reversal])))
        .toMatchObject({ code: '23514', message: 'a reversal cannot be corrected' });
    } finally { await own.end(); }
  });
});

describe('a line joins an entry only in the entry\'s own transaction (security-conditions section 2)', () => {
  const pair = (c: { q: any }, entryId: string, e: string, a: { cash: string; sales: string }, n: number) =>
    c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $5, $3, 'USD', 1, 1), ($1, $2, $6, $4, 'USD', -1, -1)`, [entryId, e, a.cash, a.sales, n, n + 1]);
  // Mutant: the trigger dropped: a balanced +x/-x pair commits onto a posted entry.
  it('a balanced pair added to a committed entry in a later transaction is refused: 42501 "journal entry <id> is posted"', async () => {
    const { AE: a } = acc();
    const id = await f.tenant(M, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '4.0000' }, { account: a.sales, amount: '-4.0000' }]));
    const r = await fail(f.tenant(M, (tx) => f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 3, $3, 'USD', 1, 1), ($1, $2, 4, $4, 'USD', -1, -1)`, [id, f.S.entity, a.cash, a.sales])));
    expect(r.code).toBe('42501');
    expect(r.message).toBe(`journal entry ${id} is posted`);
    expect(Number(one(`SELECT count(*) FROM public.journal_line WHERE entry_id = '${id}'`)[0])).toBe(2);
  });
  it('the superuser is refused too (no role is exempt)', async () => {
    const { AE: a } = acc();
    const id = await f.tenant(M, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '4.0000' }, { account: a.sales, amount: '-4.0000' }]));
    const c = await openSuper(f.db, M);
    try { expect(await failOf(pair(c, id, f.S.entity, a, 3))).toMatchObject({ code: '42501', message: `journal entry ${id} is posted` }); } finally { await c.end(); }
  });
  // Mutant: xmin compared instead of the top-level transaction id (an entry inserted inside a savepoint carries the subtransaction id).
  it('positive: lines after SAVEPOINT / RELEASE, inside the savepoint that inserted the entry, and after a rolled-back savepoint all commit', async () => {
    const { AE: a } = acc();
    const c = await openSuper(f.db, M);
    try {
      await c.q('SAVEPOINT s1');
      const id = (await c.q(entry(f.S.entity)))[0].id;
      await pair(c, id, f.S.entity, a, 1); // inside the savepoint that inserted the entry
      await c.q('RELEASE SAVEPOINT s1');
      await c.q('SAVEPOINT s2');
      await c.q(entry(f.S.entity)); // a rolled-back savepoint that did not contain this entry
      await c.q('ROLLBACK TO SAVEPOINT s2');
      await pair(c, id, f.S.entity, a, 3); // after RELEASE and the rolled-back savepoint
      await c.commit();
      expect(Number(one(`SELECT count(*) FROM public.journal_line WHERE entry_id = '${id}'`)[0])).toBe(4);
    } finally { await c.end(); }
  });
  it('created_txid is forced to the top-level transaction id: a caller\'s value is overwritten for a role holding the column', async () => {
    acc();
    const c = await openSuper(f.db, M);
    try {
      const r = await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, created_txid, source_ref) VALUES ($1, '2026-02-01', 'r', '1'::xid8, 'manual') RETURNING created_txid::text = pg_current_xact_id()::text AS same`, [f.S.entity]);
      expect(r[0].same).toBe(true);
    } finally { await c.end(); }
  });
});

// F1 (security-review @ 2c8457c1): the open-entry trigger must not tell a caller whether an entry of another entity exists, and must never let a
// line through unchecked. It branches on the identity marker, never on RLS: a user in context who is not a manager of the line's entity is refused with
// journal_line's own RLS text before any lookup (a superuser holding a viewer's marker too); a manager's lookup is scoped to the line's entity; no user in
// context (poly_owner, superuser, replica mode) is refused "is posted" by the unscoped lookup; and the trigger is ENABLE ALWAYS.
describe('F1: a line on a committed entry, one row per caller (the per-caller table)', () => {
  const RLS_LINE = 'new row violates row-level security policy for table "journal_line"';
  const LINE = (p: string, label: string, acct: string) =>
    `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ('${p}', '${label}', 3, '${acct}', 'USD', 1, 1)`;
  const RANDOM = '3f1c2b4e-9a77-4c1d-8e55-0a6b7c8d9e10';
  let P: string; // a committed entry of E
  beforeAll(async () => {
    const { AE: a } = acc();
    P = await f.tenant(M, (tx) => postEntry(f, tx, f.S.entity, [{ account: a.cash, amount: '7.0000' }, { account: a.sales, amount: '-7.0000' }]));
  });
  const E = () => f.S.entity, F = () => f.S.otherEntity;
  const acctOf = (label: string) => (label === f.S.entity ? acc().AE.cash : acc().AF.cash);
  /** A line as a signed-in poly_app user (marker kind session). */
  const asApp = (uid: string, p: string, label: string) => fail(f.tenant(uid, (tx) => f.q(tx, LINE(p, label, acctOf(label)))));
  const norm = (r: { code: string; message: string; constraint?: string }, p: string) => ({ code: r.code, message: r.message.replace(p, '<P>'), constraint: r.constraint ?? null });
  const POSTED = (p: string) => ({ code: '42501', message: `journal entry ${p} is posted`, constraint: null });

  it('manager of E, line labelled E: 42501 "journal entry <P> is posted"', async () => {
    expect(norm(await asApp(M, P, E()), P)).toEqual(norm(POSTED(P), P));
  });
  // Mutant (steps 2 and 3 removed): the viewer reads "is posted", which tells E's UUID space apart from a random one.
  it('viewer of E, line labelled E: 42501 and the journal_line RLS text, not "is posted"', async () => {
    expect(norm(await asApp(V, P, E()), P)).toEqual({ code: '42501', message: RLS_LINE, constraint: null });
  });
  it('outsider (signed in, no role on E), line labelled E: 42501 and the journal_line RLS text', async () => {
    expect(norm(await asApp(X, P, E()), P)).toEqual({ code: '42501', message: RLS_LINE, constraint: null });
  });
  // Mutant: step 3 without AND e.entity_id = NEW.entity_id: the manager of F reads "is posted" for E's entry.
  it('manager of F (not a member of E), line labelled F: 23503 on journal_line_entry_fk (the scoped lookup finds nothing in F)', async () => {
    const r = await asApp(X, P, F());
    expect(r.code).toBe('23503');
    expect(r.constraint).toBe('journal_line_entry_fk');
  });
  it('manager of F, line labelled E: 42501 and the journal_line RLS text', async () => {
    expect(norm(await asApp(X, P, E()), P)).toEqual({ code: '42501', message: RLS_LINE, constraint: null });
  });
  // F1 frozen form (ee01ad53): with no user in context the trigger raises "no user in context" before any lookup, for every caller alike.
  // Mutant: step 2 as a lookup of any form, or as RETURN NEW: marker-less poly_app reads "is posted" or commits; the superuser rows commit.
  const NOUSER = 'no user in context';
  it('poly_app with no marker (no enter_session), line labelled E: 42501 "no user in context"', () => {
    expectRefused(runAs(f.db, 'poly_app', LINE(P, E(), acctOf(E()))), '42501', NOUSER, 'poly_app, no marker');
  });
  it('poly_worker, no marker: 42501 "permission denied for table journal_line" (no INSERT grant; the privilege check runs before any trigger)', () => {
    expectRefused(runAs(f.db, 'poly_worker', LINE(P, E(), acctOf(E()))), '42501', 'permission denied for table journal_line', 'poly_worker');
  });
  it('poly_owner, no marker: 42501 "no user in context"', () => {
    expectRefused(runAs(f.db, 'poly_owner', LINE(P, E(), acctOf(E()))), '42501', NOUSER, 'poly_owner');
  });
  it('superuser, no marker: 42501 "no user in context"', () => {
    expectRefused(runAs(f.db, null, LINE(P, E(), acctOf(E()))), '42501', NOUSER, 'superuser');
  });
  // Mutant: the trigger left ENABLE (origin): replica mode switches it off and the line commits (the foreign keys are off too).
  it('superuser, no marker, session_replication_role = replica: 42501 "no user in context" (the trigger is ENABLE ALWAYS)', () => {
    expectRefused(runAs(f.db, null, LINE(P, E(), acctOf(E())), { replica: true }), '42501', NOUSER, 'replica');
    expect(Number(one(`SELECT count(*) FROM public.journal_line WHERE entry_id = '${P}'`)[0])).toBe(2);
  });
  // Mutant: step 2 as RETURN NEW: the superuser bypasses RLS, so a viewer's marker would let the line commit.
  it('superuser holding a viewer\'s marker, line labelled E: 42501 and the journal_line RLS text, raised by the trigger (RLS is bypassed)', async () => {
    const c = await openSuper(f.db, V);
    try { expect(await failOf(c.q(LINE(P, E(), acctOf(E()))))).toMatchObject({ code: '42501', message: RLS_LINE }); } finally { await c.end(); }
  });
  it('the trigger is ENABLE ALWAYS and stays a poly_journal definer', () => {
    expect(one(`SELECT t.tgenabled, p.prosecdef, pg_get_userbyid(p.proowner) FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'journal_line_10_open_entry' AND t.tgrelid = 'public.journal_line'::regclass`)).toEqual(['A', 't', 'poly_journal']);
  });

  describe('controls: a random uuid that names no entry gives the same answers, so the signal is closed', () => {
    it('viewer, outsider, manager of F labelled E: the same RLS text as for P', async () => {
      for (const [uid, label] of [[V, E()], [X, E()]] as const) {
        const a = await asApp(uid, P, label), b = await asApp(uid, RANDOM, label);
        expect(norm(b, RANDOM), uid).toEqual(norm(a, P));
        expect(b.message, uid).toBe(RLS_LINE);
      }
    });
    it('manager of E and manager of F: 23503 on journal_line_entry_fk for a random uuid, and for P naming a foreign entry', async () => {
      const own = await asApp(M, RANDOM, E());
      expect([own.code, own.constraint]).toEqual(['23503', 'journal_line_entry_fk']);
      const foreign = await asApp(X, RANDOM, F());
      expect([foreign.code, foreign.constraint]).toEqual(['23503', 'journal_line_entry_fk']);
      const viaP = await asApp(X, P, F());
      expect([viaP.code, viaP.constraint]).toEqual([foreign.code, foreign.constraint]);
    });
    // Every caller who is not a manager of the line's entity gets the same result for a real committed entry as for an unknown id.
    it('every marker-less caller, and the viewer-marked superuser, gets the same answer for P as for a random uuid', async () => {
      const runs: [string, (p: string) => Promise<{ code: string; message: string }> | { code: string; message: string }][] = [
        ['poly_app, no marker', (p) => { const r = runAs(f.db, 'poly_app', LINE(p, E(), acctOf(E()))); return { code: r.sqlstate ?? '', message: /ERROR:\s+\w+:\s+(.*)/.exec(r.err)?.[1] ?? '' }; }],
        ['poly_worker, no marker', (p) => { const r = runAs(f.db, 'poly_worker', LINE(p, E(), acctOf(E()))); return { code: r.sqlstate ?? '', message: /ERROR:\s+\w+:\s+(.*)/.exec(r.err)?.[1] ?? '' }; }],
        ['poly_owner', (p) => { const r = runAs(f.db, 'poly_owner', LINE(p, E(), acctOf(E()))); return { code: r.sqlstate ?? '', message: /ERROR:\s+\w+:\s+(.*)/.exec(r.err)?.[1] ?? '' }; }],
        ['superuser', (p) => { const r = runAs(f.db, null, LINE(p, E(), acctOf(E()))); return { code: r.sqlstate ?? '', message: /ERROR:\s+\w+:\s+(.*)/.exec(r.err)?.[1] ?? '' }; }],
        ['superuser, replica', (p) => { const r = runAs(f.db, null, LINE(p, E(), acctOf(E())), { replica: true }); return { code: r.sqlstate ?? '', message: /ERROR:\s+\w+:\s+(.*)/.exec(r.err)?.[1] ?? '' }; }],
        ['superuser, viewer marker', async (p) => { const c = await openSuper(f.db, V); try { const x = await failOf(c.q(LINE(p, E(), acctOf(E())))); return { code: x?.code ?? 'committed', message: x?.message ?? '' }; } finally { await c.end(); } }],
      ];
      for (const [name, run] of runs) {
        const a = await run(P), b = await run(RANDOM);
        expect(b, name).toEqual(a);
        expect(a.code, `${name} is refused`).toBe('42501');
        expect(a.message, `${name} does not say posted`).not.toMatch(/is posted/);
      }
    });
  });
});

// Replica mode (security-review "Replica mode" @ 464036c4): the stamp, the two-line check, the mirror check and the balance check are ENABLE ALWAYS, so a
// superuser who sets session_replication_role = replica meets the same refusals as a direct insert, and the stamp still forces number, actor and txid.
// Each row plants a forged marker (the superuser can write app.tx_identity) and supplies its own number, actor and created_txid, so on a build where the
// trigger is origin-only the entry commits. Mutant for each: the trigger back to ENABLE (origin).
describe('replica mode: the entry triggers fire (ENABLE ALWAYS)', () => {
  let n = 0;
  const fresh = async () => { const e = await scratchEntity(f, O); return { e, a: seedAccounts(f.db, e, `rp${++n}`) }; };
  const ENTRY = `INSERT INTO public.journal_entry (entity_id, posting_date, description, journal_number, actor_kind, actor_id, created_txid, reverses_entry_id, source_ref)
    VALUES ($1, '2026-02-01', 'replica', $2, 'user', $3, pg_current_xact_id(), $4, CASE WHEN $4::uuid IS NULL THEN 'manual' END) RETURNING id`;
  const line = (c: { q: any }, id: string, e: string, acct: string, no: number, amt: string) =>
    c.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5, $5)`, [id, e, no, acct, amt]);
  /** A superuser connection in replica mode holding a forged marker for the entity's owner. */
  const replica = async () => { const c = await openSuper(f.db, O); await c.q(`SET LOCAL session_replication_role = replica`); return c; };

  it('catalog: journal_entry_10_stamp, journal_entry_20_lines, journal_entry_30_mirror and journal_line_20_balanced are tgenabled A', () => {
    const rows = must(`SELECT t.tgname, t.tgenabled FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname IN ('journal_entry_10_stamp', 'journal_entry_20_lines', 'journal_entry_30_mirror', 'journal_line_20_balanced') ORDER BY 1`, f.db).rows;
    expect(rows).toEqual([['journal_entry_10_stamp', 'A'], ['journal_entry_20_lines', 'A'], ['journal_entry_30_mirror', 'A'], ['journal_line_20_balanced', 'A']]);
  });
  // Mutant: the stamp left ENABLE: the entry commits with no marker.
  it('an entry with no user in context: 42501 "no user in context", nothing stored', async () => {
    const { e } = await fresh();
    const c = await openSuper(f.db, null);
    try {
      await c.q(`SET LOCAL session_replication_role = replica`);
      expect(await failOf(c.q(ENTRY, [e, 9001, O, null]))).toMatchObject({ code: '42501', message: 'no user in context' });
    } finally { await c.end(); }
    expect(Number(one(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`)[0])).toBe(0);
  });
  // Mutant: the stamp left ENABLE: the caller's number, actor and txid stand and the counter does not move.
  it('with a marker, the stamp still forces the number from the counter, and the entry commits', async () => {
    const { e, a } = await fresh();
    const c = await replica();
    try {
      const id = (await c.q(ENTRY, [e, 9001, X, null]))[0].id;
      await line(c, id, e, a.cash, 1, '2.0000'); await line(c, id, e, a.sales, 2, '-2.0000');
      await c.commit();
    } finally { await c.end(); }
    expect(one(`SELECT journal_number, actor_id FROM public.journal_entry WHERE entity_id = '${e}'`)).toEqual(['1', O]);
    expect(counter(e)).toBe(1);
  });
  // Mutant: journal_entry_20_lines left ENABLE: a one-line entry commits.
  it('a one-line entry: 23514 "journal entry <id> has fewer than two lines" at commit', async () => {
    const { e, a } = await fresh();
    const c = await replica();
    try {
      const id = (await c.q(ENTRY, [e, 9002, O, null]))[0].id;
      await line(c, id, e, a.cash, 1, '1.0000');
      expect(await failOf(c.commit())).toMatchObject({ code: '23514', message: `journal entry ${id} has fewer than two lines` });
    } finally { await c.end(); }
    expect(Number(one(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`)[0])).toBe(0);
  });
  // Mutant: journal_line_20_balanced left ENABLE: an unbalanced entry commits.
  it('an unbalanced entry: 23514 "journal entry <id> is not balanced" at commit', async () => {
    const { e, a } = await fresh();
    const c = await replica();
    try {
      const id = (await c.q(ENTRY, [e, 9003, O, null]))[0].id;
      await line(c, id, e, a.cash, 1, '3.0000'); await line(c, id, e, a.sales, 2, '-2.0000');
      expect(await failOf(c.commit())).toMatchObject({ code: '23514', message: `journal entry ${id} is not balanced` });
    } finally { await c.end(); }
    expect(Number(one(`SELECT count(*) FROM public.journal_line WHERE entity_id = '${e}'`)[0])).toBe(0);
  });
  // Each balance trigger is a second layer for the other (both run the same check at commit), so one back at origin is invisible to the rows above.
  // The other is switched off by name in this rolled-back transaction, so only the trigger under test can refuse (as R13's second-layer case does).
  // Mutant: journal_entry_20_lines at origin: the one-line entry commits.
  it('journal_entry_20_lines alone (the line-side trigger disabled by name): a one-line entry is refused 23514 "has fewer than two lines"', async () => {
    const { e, a } = await fresh();
    const c = await replica();
    try {
      await c.q('ALTER TABLE public.journal_line DISABLE TRIGGER journal_line_20_balanced');
      const id = (await c.q(ENTRY, [e, 9006, O, null]))[0].id;
      await line(c, id, e, a.cash, 1, '1.0000');
      expect(await failOf(c.commit())).toMatchObject({ code: '23514', message: `journal entry ${id} has fewer than two lines` });
    } finally { await c.end(); }
  });
  // Mutant: journal_line_20_balanced at origin: the unbalanced entry commits.
  it('journal_line_20_balanced alone (the entry-side trigger disabled by name): an unbalanced entry is refused 23514 "is not balanced"', async () => {
    const { e, a } = await fresh();
    const c = await replica();
    try {
      await c.q('ALTER TABLE public.journal_entry DISABLE TRIGGER journal_entry_20_lines');
      const id = (await c.q(ENTRY, [e, 9007, O, null]))[0].id;
      await line(c, id, e, a.cash, 1, '3.0000'); await line(c, id, e, a.sales, 2, '-2.0000');
      expect(await failOf(c.commit())).toMatchObject({ code: '23514', message: `journal entry ${id} is not balanced` });
    } finally { await c.end(); }
  });
  // Mutant: journal_entry_30_mirror left ENABLE: a reversal that does not mirror its original commits.
  it('a reversal that does not mirror its original (balanced, but 5 and -5 against 2 and -2): 23514 "journal entry <id> does not mirror <original>"', async () => {
    const { e, a } = await fresh();
    const original = await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '2.0000' }, { account: a.sales, amount: '-2.0000' }]));
    const c = await replica();
    try {
      const id = (await c.q(ENTRY, [e, 9004, O, original]))[0].id;
      // ruling Addendum 1 (SC2 L1): refused at the line insert, with the entry's id, not at commit
      expect(await failOf(line(c, id, e, a.cash, 1, '-5.0000'))).toMatchObject({ code: '23514', message: `journal entry ${id} does not mirror ${original}` });
    } finally { await c.end(); }
    expect(Number(one(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`)[0])).toBe(1);
  });
  // Architect build review B1: the case above stops at L1 (0053) at the line insert, so _30 itself needs an input L1 admits: a reversal whose lines each
  // mirror a line of the original and balance, with a balanced pair of the original's lines missing. Replica mode, so _30's ENABLE ALWAYS is what is proved.
  it('a reversal omitting a balanced pair of its original: every line insert passes, and _30 refuses it at COMMIT in replica mode (23514)', async () => {
    const { e, a } = await fresh();
    const original = await f.tenant(O, (tx) => postEntry(f, tx, e, [{ account: a.cash, amount: '2.0000' }, { account: a.sales, amount: '-2.0000' }, { account: a.cash, amount: '2.0000' }, { account: a.sales, amount: '-2.0000' }]));
    const c = await replica();
    try {
      const id = (await c.q(ENTRY, [e, 9005, O, original]))[0].id;
      await line(c, id, e, a.cash, 1, '-2.0000'); await line(c, id, e, a.sales, 2, '2.0000'); // both admitted: no throw before the commit
      expect(await failOf(c.commit())).toMatchObject({ code: '23514', message: `journal entry ${id} does not mirror ${original}` });
    } finally { await c.end(); }
    expect(Number(one(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${e}'`)[0])).toBe(1);
  });
});

void O;
