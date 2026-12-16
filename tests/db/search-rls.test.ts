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
import { must } from './helpers/sql';
import { one, type User, type World } from './helpers/posting';
import {
  EMPTY_TOTALS, TOP_KEYS, adjusted, category, composerStatements, custodialWith, dropOpenPolicies, entityName, found, handEntry, ownPerson, plantOpenPolicies,
  postedBank, recordStatements, searchRoute, seat, transactionOf, waiting, type SearchAnswer,
} from './helpers/search';

let db: string;
let A: World;
let B: World;
let F: World;
let U: User;
let L: { user: User; person: string };
let foreignJn: string;
/** U's own Person (hooks.server.ts provisions it on U's first request), so U's visible entities are A, B and it. */
let Up: string;
const scope = () => [A.e, B.e, Up].sort();
let wombat: { A: string; B: string; F: string };

const ids = (a: SearchAnswer) => a.entities.map((e) => e.id).sort();
const nothing = (a: SearchAnswer) => ({ accounts: a.accounts, posted: a.posted, unposted: a.unposted, journalEntry: a.journalEntry, totals: a.totals });
const EMPTY = { accounts: [], posted: [], unposted: [], journalEntry: [], totals: EMPTY_TOTALS };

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
  // seceng-225 (linkedLegs once per entity): an adjustment with a linked leg in both of U's entities and in F
  wombat = { A: (await adjusted(A, 'Wombat figure')).entryId, B: (await adjusted(B, 'Wombat figure')).entryId, F: (await adjusted(F, 'Wombat figure')).entryId };
  expect((await api('GET', '/api/v1/entities', { handle: U.handle })).status).toBe(200);
  Up = ownPerson(db, U);
  // Journal numbers count per entity, so F's first ones are also A's and B's: F's probe number is one A and B do not hold.
  const top = (e: string) => Number(one(db, `SELECT coalesce(max(journal_number), 0)::text FROM public.journal_entry WHERE entity_id = '${e}'`));
  while (Number(foreignJn) <= Math.max(top(A.e), top(B.e))) foreignJn = (await handEntry(F, 'Quokka filler')).journalNumber;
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
  it('U finds A\'s word in every group, and entities are exactly A, B and U\'s own Person, with their names  [red if: the route is missing or the scope is wrong]', async () => {
    const a = await found(U, { q: 'amberly' });
    expect(Object.keys(a).sort()).toEqual(TOP_KEYS);
    expect(ids(a)).toEqual(scope());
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
    // the helper's session persists: RESET ROLE in its own call, so `one` reads the SELECT and later superuser SQL runs as superuser
    let seen: string;
    try { seen = one(db, `SET ROLE poly_app; SELECT count(*)::text FROM public.raw_transaction WHERE entity_id = '${F.e}'`); } finally { must('RESET ROLE', db); }
    expect(Number(seen), 'the planted policy is in force').toBeGreaterThan(0);
  });
  it.each([['quokka'], ['Quokka Mart'], ['quokka run'], ['quokka line'], ['quokka hand'], ['quokka memo'], ['quokka waiting'], ['quokka bank'], ['9QK1'], ['quokka fees']])(
    '%s finds nothing in any group, totals 0, F not in entities  [red if: the bound array is dropped from a statement]', async (q) => {
      const a = await found(U, { q });
      expect(nothing(a)).toEqual(EMPTY);
      expect(ids(a)).toEqual(scope());
    });
  it('seceng-225: an adjustment in A, in B and in F: A\'s and B\'s rows carry signedAmount; F\'s is absent (linkedLegs per entity, under the plant)  [red if: a foreign entry is read or decorated]', async () => {
    const a = await found(U, { q: 'wombat figure' });
    expect(a.posted.map((r) => r.entryId).sort()).toEqual([wombat.A, wombat.B].sort());
    for (const r of a.posted) expect(r.signedAmount, r.entityId).toBe('25.00');
    expect(JSON.stringify(a)).not.toContain(wombat.F);
    expect(JSON.stringify(a)).not.toContain(F.e);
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
    expect(theirs.body.journalEntry).toEqual([]);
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
    const array = scope();
    const bound = (v: unknown): string[] | null => {
      if (Array.isArray(v)) return (v as string[]).slice().sort();
      if (typeof v === 'string' && /^\{.*\}$/.test(v)) return v.slice(1, -1).split(',').filter(Boolean).sort();
      return null;
    };
    expect(bound(after[2]!.values?.[0])).toEqual(array);
    // the searched statements: those naming a searched table (the session's own bookkeeping, e.g. pg_current_xact_id, is not one)
    const matches = after.slice(3).filter((s) => /\b(raw_transaction|journal_entry|journal_line|ledger_account|custodial_account)\b/.test(s.text));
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
  // Through the route every caller holds an own Person (hooks.server.ts), so SC2's empty list is reached through the composer, in a session
  // that never ran the hook: no seat and no own Person.
  it('no visible entity (composer, a user who never loaded a page): entities [], every group empty, and nothing after the membership read names a searched table  [red if: the early return is removed]', async () => {
    const lone = signedIn(db, { name: 'Nora Noseat' });
    expect(one(db, `SELECT count(*)::text FROM public.entity WHERE self_user_id = '${lone.id}'`), 'fixture: no own Person').toBe('0');
    const { answer, sent } = await composerStatements(lone, { q: 'amberly' });
    expect(answer).toEqual({ entities: [], ...EMPTY });
    const at = sent.findIndex((s) => /app\.visible_entities\(\)/.test(s.text));
    expect(at, 'the membership was read').toBeGreaterThanOrEqual(0);
    for (const s of sent.slice(at + 1)) expect(s.text).not.toMatch(/raw_transaction|journal_entry|journal_line|ledger_account|custodial_account|to_tsquery/);
  });
  it('through the route a seatless caller sees only its own Person: entities [own Person], every group empty', async () => {
    const lone = signedIn(db, { name: 'Nina Noseat' });
    const a = await searchRoute(lone, { q: 'amberly' });
    expect(a.status, a.text).toBe(200);
    expect(a.body).toEqual({ entities: [{ id: ownPerson(db, lone), name: one(db, `SELECT name FROM public.entity WHERE id = '${ownPerson(db, lone)}'`) }], ...EMPTY });
  });
  it('signed out is 401  [red if: the route answers without a session]', async () => {
    const r = await searchRoute(null, { q: 'amberly' });
    expect(r.status).toBe(401);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
});
