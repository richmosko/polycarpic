// POLY-225 SC1, SC2, SC7 (security.md @ 8a1782172; ruling.md §3, §5 @ c5a0a87f5): search is scoped by membership twice, the policy and a
// bound array of app.visible_entities(), so a permissive SELECT policy landing later on any searched table still finds no foreign row.
// Fixture identities (this file's own): U holds a manager seat in A and a viewer seat in B; F is an entity U holds no seat in, and every
// searchable field of F carries the word "Quokka"; L is a user with an own Person whose seat in A is locked (no second step).
// Titles end [red if: <wrong build>]. The plants (USING (true) policies) are committed in this file's own database and dropped after.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect, signedIn } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { lockOnly } from './helpers/locked';
import { one, type User, type World } from './helpers/posting';
import {
  EMPTY_TOTALS, TOP_KEYS, category, custodialWith, dropOpenPolicies, entityName, found, handEntry, plantOpenPolicies, postedBank, recordStatements,
  searchRoute, seat, transactionOf, waiting, type SearchAnswer,
} from './helpers/search';

let db: string;
let A: World;
let B: World;
let F: World;
let U: User;
let L: { user: User; person: string };
let foreignJn: string;

const ids = (a: SearchAnswer) => a.entities.map((e) => e.id).sort();
const nothing = (a: SearchAnswer) => ({ accounts: a.accounts, posted: a.posted, unposted: a.unposted, journalEntry: a.journalEntry, totals: a.totals });
const EMPTY = { accounts: [], posted: [], unposted: [], journalEntry: null, totals: EMPTY_TOTALS };

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  A = await fedWorld(db);
  B = await fedWorld(db);
  F = await fedWorld(db);
  U = A.manager;
  seat(B, U, 'viewer');
  // A's own word, so each guard has a case it admits
  await category(A, 'living_expense', 'Amberly fees');
  await postedBank(A, 'Amberly Market', { memo: 'Amberly run' });
  waiting(A, 'Amberly Waiting');
  await postedBank(B, 'Borealis Market');
  // F: every searched field carries Quokka (ruling §1's table)
  await category(F, 'living_expense', 'Quokka fees');
  await custodialWith(F, 'Quokka vault', 'Quokka Bank', 'checking', '9QK1');
  const fb = await postedBank(F, 'Quokka Mart', { memo: 'Quokka run', lineMemo: 'quokka line' });
  foreignJn = fb.journalNumber;
  await handEntry(F, 'Quokka hand', { memo: 'quokka memo' });
  waiting(F, 'Quokka Waiting');
  // L: own Person (provisioned by the entities read), a seat in A, then locked: A's seat drops, the own Person stays (0043)
  const l = signedIn(db, { name: 'Lena Locked' });
  expect((await api('GET', '/api/v1/entities', { handle: l.handle })).status).toBe(200);
  const person = one(db, `SELECT id FROM public.entity WHERE self_user_id = '${l.id}'`);
  seat(A, l, 'manager');
  lockOnly(db, l.id);
  L = { user: l, person };
});
afterAll(async () => { dropOpenPolicies(db); await disconnect(); });

describe('scope without a plant (the positive cases)', () => {
  it('U finds A\'s word in every group, and entities are exactly A and B with their names  [red if: the route is missing or the scope is wrong]', async () => {
    const a = await found(U, { q: 'amberly' });
    expect(Object.keys(a).sort()).toEqual(TOP_KEYS);
    expect(ids(a)).toEqual([A.e, B.e].sort());
    expect(a.entities.find((e) => e.id === A.e)!.name).toBe(entityName(A));
    expect(a.accounts.map((r) => r.name)).toEqual(['Amberly fees']);
    expect(a.posted).toHaveLength(1);
    expect(a.unposted.map((r) => r.payee)).toEqual(['Amberly Waiting']);
    expect(a.totals).toEqual({ accounts: 1, posted: 1, unposted: 1 });
  });
  it('Quokka, held only in F, finds nothing and totals are 0  [red if: a foreign row is read]', async () => {
    const a = await found(U, { q: 'quokka' });
    expect(nothing(a)).toEqual(EMPTY);
    expect(ids(a)).not.toContain(F.e);
  });
});

describe('SC1: a USING (true) SELECT policy for poly_app on every searched table still finds no foreign row', () => {
  beforeAll(() => plantOpenPolicies(db));
  afterAll(() => dropOpenPolicies(db));
  it('the plant opens the tables (fixture check: poly_app reads F\'s raw rows without a seat)', async () => {
    const r = await searchRoute(U, { q: 'quokka' });
    expect(r.status, r.text).toBe(200);
    // the plant is live: the same role, through another read, would see F's row
    const seen = one(db, `SET ROLE poly_app; SELECT count(*)::text FROM public.raw_transaction WHERE entity_id = '${F.e}'; RESET ROLE;`);
    expect(Number(seen), 'the planted policy is in force').toBeGreaterThan(0);
  });
  it.each([['quokka'], ['Quokka Mart'], ['quokka run'], ['quokka line'], ['quokka hand'], ['quokka memo'], ['quokka waiting'], ['quokka bank'], ['9QK1'], ['quokka fees']])(
    '%s finds nothing in any group, totals 0, F not in entities  [red if: the bound array is dropped from a statement]', async (q) => {
      const a = await found(U, { q });
      expect(nothing(a)).toEqual(EMPTY);
      expect(ids(a)).toEqual([A.e, B.e].sort());
    });
  it('each group asked alone (`group`) finds nothing of F either  [red if: the group statement lacks the array]', async () => {
    for (const group of ['accounts', 'posted', 'unposted'] as const) {
      const a = await found(U, { q: 'quokka', group });
      expect(nothing(a), group).toEqual(EMPTY);
    }
  });
  it('A\'s own word is still found under the plant (the guard admits)', async () => {
    const a = await found(U, { q: 'amberly' });
    expect(a.totals).toEqual({ accounts: 1, posted: 1, unposted: 1 });
  });
  it('SC7: F\'s Journal ID answers byte-equal to a number that exists nowhere  [red if: a seatless entity\'s entry is returned or shaped differently]', async () => {
    const theirs = await searchRoute(U, { q: `je-${foreignJn}` });
    const none = await searchRoute(U, { q: 'je-999999999' });
    expect(theirs.status, theirs.text).toBe(200);
    expect(theirs.body.journalEntry).toBeNull();
    expect(theirs.text).toBe(none.text);
  });
});

describe('SC1: the statements, in the route\'s own transaction', () => {
  it('repeatable read; set_config(statement_timeout, 3000, true), then visible_entities(), then the entity list by ANY($1) with purged_at IS NULL; every later statement binds the same array; no entity id in any SQL text; no named statement  [red if: the order, the array or the binding differs]', async () => {
    const rec = recordStatements();
    let a;
    try { a = await searchRoute(U, { q: 'amberly' }); } finally { rec.stop(); }
    expect(a.status, a.text).toBe(200);
    const tx = transactionOf(rec.sent, /app\.visible_entities\(\)/);
    expect(tx[0]!.text).toMatch(/^\s*BEGIN ISOLATION LEVEL REPEATABLE READ/i);
    const after = tx.slice(tx.findIndex((s) => /app\.enter_session/.test(s.text)) + 1);
    expect(after[0]!.text).toMatch(/set_config\(\s*'statement_timeout'\s*,\s*'3000'\s*,\s*true\s*\)/);
    expect(after[1]!.text).toMatch(/app\.visible_entities\(\)/);
    expect(after[2]!.text).toMatch(/public\.entity\b[\s\S]*id\s*=\s*ANY\(\s*\$1(::uuid\[\])?\s*\)[\s\S]*purged_at\s+IS\s+NULL/i);
    const array = [A.e, B.e].sort();
    const bound = (v: unknown): string[] | null => {
      if (Array.isArray(v)) return (v as string[]).slice().sort();
      if (typeof v === 'string' && /^\{.*\}$/.test(v)) return v.slice(1, -1).split(',').filter(Boolean).sort();
      return null;
    };
    expect(bound(after[2]!.values?.[0])).toEqual(array);
    const matches = after.slice(3).filter((s) => !/^\s*(COMMIT|ROLLBACK)/i.test(s.text));
    expect(matches.length, 'at least the three group statements ran').toBeGreaterThanOrEqual(3);
    for (const s of matches) {
      expect(s.text, 'entity_id = ANY($n) in every searched statement').toMatch(/entity_id\s*=\s*ANY\(\s*\$\d+(::uuid\[\])?\s*\)/i);
      expect((s.values ?? []).map(bound).some((b) => JSON.stringify(b) === JSON.stringify(array)), 'the same array, bound').toBe(true);
    }
    for (const s of tx) {
      for (const e of [A.e, B.e, F.e]) expect(s.text, 'never spelled into SQL text').not.toContain(e);
      expect(s.name, 'never a named prepared statement').toBeUndefined();
    }
  });
});

describe('the locked seat (0043) and no visible entity (SC2)', () => {
  it('L\'s locked seat in A: A\'s word finds nothing, entities is L\'s own Person alone  [red if: visible_entities without the seat_locked clause]', async () => {
    const a = await found(L.user, { q: 'amberly' });
    expect(nothing(a)).toEqual(EMPTY);
    expect(ids(a)).toEqual([L.person]);
  });
  it('a caller with no seat: 200, entities [], every group empty, and no statement names a searched table after the membership read  [red if: the early return is removed]', async () => {
    const lone = signedIn(db, { name: 'Nora Noseat' });
    const rec = recordStatements();
    let a;
    try { a = await searchRoute(lone, { q: 'amberly' }); } finally { rec.stop(); }
    expect(a.status, a.text).toBe(200);
    expect(a.body).toEqual({ entities: [], ...EMPTY });
    const tx = transactionOf(rec.sent, /app\.visible_entities\(\)/);
    const at = tx.findIndex((s) => /app\.visible_entities\(\)/.test(s.text));
    for (const s of tx.slice(at + 1)) expect(s.text).not.toMatch(/raw_transaction|journal_entry|journal_line|ledger_account|custodial_account|to_tsquery/);
  });
  it('signed out is 401  [red if: the route answers without a session]', async () => {
    const r = await searchRoute(null, { q: 'amberly' });
    expect(r.status).toBe(401);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});
