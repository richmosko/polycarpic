// POLY-244 item 2 (build-notes.md; backend-244's form at 83a2c10f7): the posted group's order holds through ties. searchPosted takes the
// first rows by (date, journal number, label) WITH TIES before it reads their sums, then orders by the full key and cuts at the limit. A tie
// on those three, between hand units, happens only across entities the caller is seated in (journal_number is unique per entity); inside
// one entity, only between the bank rows of one grouped entry (same date, same payee, one journal number). Here: seven newer rows, then a
// tied run straddling the eighth row: three hand entries with one journal number, one date and one description in three entities (amounts
// 50, 20, 50: the last pair is settled by id), and a grouped bank pair with the same date and payee (amounts -30, -40).
// The expected order is the route's own key (posted date desc, journal number desc, label, amount, id), worked out here from the rows'
// stored values; it is the answer f64378ee2 gives. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { debit, one, post, raw, rowRef, type World } from './helpers/posting';
import { CAP, found, handEntry, seat, type PostedRow } from './helpers/search';

const WORD = 'tiebreak';
const TIED = '2026-09-10';
let db: string;
let w: World, x: World, y: World;

const nextNumber = (v: World): number => Number(one(db, `SELECT coalesce(max(journal_number), 0) + 1 FROM public.journal_entry WHERE entity_id = '${v.e}'`));

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  x = await fedWorld(db);
  y = await fedWorld(db);
  seat(x, w.manager, 'manager');
  seat(y, w.manager, 'manager');
  for (let d = 20; d < 27; d++) await handEntry(w, `Tiebreak newer ${d}`, { date: `2026-09-${d}` });
  // The grouped bank pair in w, below the tied hand run in journal-number order once w is padded up.
  const a = raw(w, { amount: '-30.00', payee: 'Tiebreak rent', date: TIED }), b = raw(w, { amount: '-40.00', payee: 'Tiebreak rent', date: TIED });
  const g = await post(w, w.manager, { rows: [rowRef(a), rowRef(b)], lines: [debit(w.expenses, '70.00')] });
  expect(g.status, `fixture: grouped post ${g.text}`).toBe(200);
  // One journal number for the three tied hand entries: pad each entity up to the highest next number with entries search does not find.
  const target = Math.max(...[w, x, y].map(nextNumber));
  for (const v of [w, x, y]) while (nextNumber(v) < target) await handEntry(v, 'padding', { date: '2026-01-02' });
  // The smallest amount, which the key puts first, goes to the entity with the highest id. A cut at the limit that keeps ties in their
  // arrival order (entity id, then entry id, from the matching set) keeps the lowest entity's entry, so it keeps the wrong one: a cut without
  // its ties is red on every run, not one run in three.
  const byId = [w, x, y].sort((p, q) => (p.e < q.e ? -1 : 1));
  for (const [i, v] of byId.entries()) await handEntry(v, 'Tiebreak rent', { date: TIED, amount: i === 2 ? '20.00' : '50.00' });
}, 120_000);
afterAll(async () => { await disconnect(); });

/** The unit's amount as the order reads it: a bank row's own amount; a hand entry's debits. */
const amountOf = (r: PostedRow): number => Number(r.kind === 'bank'
  ? one(db, `SELECT amount FROM public.raw_transaction WHERE id = '${r.id}'`)
  : one(db, `SELECT sum(native_amount) FROM public.journal_line WHERE entry_id = '${r.id}' AND native_amount > 0`));
const key = (r: PostedRow) => ({ date: r.postedDate, jn: Number(r.journalNumber), label: r.label, amount: amountOf(r), id: r.id });
const ordered = (rows: PostedRow[]) => rows.map(key).sort((p, q) =>
  q.date.localeCompare(p.date) || q.jn - p.jn || (p.label < q.label ? -1 : p.label > q.label ? 1 : 0) || p.amount - q.amount || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));

describe('POLY-244 the posted group through ties on (date, journal number, label)', () => {
  it('the fixture: three hand entries in three entities share date, journal number and label; a grouped bank pair shares date, journal number and payee', async () => {
    const a = await found(w.manager, { q: WORD, group: 'posted' });
    const tied = a.posted.filter((r) => r.postedDate === TIED);
    const hand = tied.filter((r) => r.kind === 'hand'), bank = tied.filter((r) => r.kind === 'bank');
    expect(new Set(hand.map((r) => r.entityId)).size, 'three entities').toBe(3);
    expect(new Set(hand.map((r) => `${r.journalNumber}|${r.label}`)).size, 'one journal number and label').toBe(1);
    expect(bank.length).toBe(2);
    expect(new Set(bank.map((r) => `${r.journalNumber}|${r.label}`)).size).toBe(1);
    expect(a.totals.posted).toBe(12);
  });

  it('the full group: every row in the key\'s order (date desc, journal number desc, label, amount, id)  [red if: a tie is cut or ordered by anything but the key]', async () => {
    const a = await found(w.manager, { q: WORD, group: 'posted' });
    expect(a.posted.length).toBe(12);
    expect(a.posted.map(key)).toEqual(ordered(a.posted));
  });

  it(`the first ${CAP.posted}: the seven newer rows, then the first of the tied run by amount then id, the same as the full group's first ${CAP.posted}  [red if: the candidates before the sums stop at the limit without their ties]`, async () => {
    const all = await found(w.manager, { q: WORD, group: 'posted' });
    const top = await found(w.manager, { q: WORD });
    expect(top.posted.length).toBe(CAP.posted);
    expect(top.posted.map(key)).toEqual(ordered(all.posted).slice(0, CAP.posted));
    expect(top.posted[CAP.posted - 1]!.postedDate, 'the eighth row is in the tied run').toBe(TIED);
    expect(top.totals.posted).toBe(12);
  });
});
