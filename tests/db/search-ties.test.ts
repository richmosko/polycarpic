// POLY-244 item 2 (build-notes.md; backend-244's form at 8e3c5ba6f): the posted group's order holds through ties. searchPosted takes the
// first rows by (date, journal number, label) WITH TIES before it reads their sums, then orders by the full key and cuts at the limit. A tie
// on those three happens between hand units only across entities the caller is seated in (journal_number is unique per entity), and inside
// one entity between the bank rows of one grouped entry (same date, same payee, one journal number). Here: five newer rows; then a grouped
// bank entry of 20 rows on one date with one payee (amounts -1 to -20), rows 6 to 25, so the first eight end inside it; then, on an earlier
// date, three hand entries with one journal number and description in three entities (50, 20, 50), whose order the full group checks.
// A cut without its ties keeps 3 of the 20 bank rows in an order the key does not fix; it keeps the right three (-20, -19, -18) about once
// in 1,140 runs. The expected order is the route's own key (posted date desc, journal number desc, label, amount, id), worked out here from
// the rows' stored values; it is the answer f64378ee2 gives. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { debit, one, post, raw, rowRef, type World } from './helpers/posting';
import { CAP, found, handEntry, seat, type PostedRow } from './helpers/search';

const WORD = 'tiebreak';
const TIED = '2026-09-10';
const BANK = '2026-09-12';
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
  for (let d = 20; d < 25; d++) await handEntry(w, `Tiebreak newer ${d}`, { date: `2026-09-${d}` });
  // The grouped bank entry, two days after the hand run, so its rows come first after the newer five.
  const rows = Array.from({ length: 20 }, (_, k) => raw(w, { amount: `-${k + 1}.00`, payee: 'Tiebreak rent', date: BANK }));
  const g = await post(w, w.manager, { rows: rows.map((r) => rowRef(r)), lines: [debit(w.expenses, '210.00')] });
  expect(g.status, `fixture: grouped post ${g.text}`).toBe(200);
  // One journal number for the three tied hand entries: pad each entity up to the highest next number with entries search does not find.
  const target = Math.max(...[w, x, y].map(nextNumber));
  for (const v of [w, x, y]) while (nextNumber(v) < target) await handEntry(v, 'padding', { date: '2026-01-02' });
  await handEntry(w, 'Tiebreak rent', { date: TIED, amount: '50.00' });
  await handEntry(x, 'Tiebreak rent', { date: TIED, amount: '20.00' });
  await handEntry(y, 'Tiebreak rent', { date: TIED, amount: '50.00' });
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
  it('the fixture: three hand entries in three entities share date, journal number and label; a grouped bank entry of 20 rows shares date, journal number and payee', async () => {
    const a = await found(w.manager, { q: WORD, group: 'posted' });
    const hand = a.posted.filter((r) => r.postedDate === TIED && r.kind === 'hand'), bank = a.posted.filter((r) => r.postedDate === BANK && r.kind === 'bank');
    expect(new Set(hand.map((r) => r.entityId)).size, 'three entities').toBe(3);
    expect(new Set(hand.map((r) => `${r.journalNumber}|${r.label}`)).size, 'one journal number and label').toBe(1);
    expect(bank.length).toBe(20);
    expect(new Set(bank.map((r) => `${r.journalNumber}|${r.label}`)).size).toBe(1);
    expect(a.totals.posted).toBe(28);
  });

  it('the full group: every row in the key\'s order (date desc, journal number desc, label, amount, id)  [red if: a tie is cut or ordered by anything but the key]', async () => {
    const a = await found(w.manager, { q: WORD, group: 'posted' });
    expect(a.posted.length).toBe(28);
    expect(a.posted.map(key)).toEqual(ordered(a.posted));
  });

  it(`the first ${CAP.posted}: the five newer rows, then the three lowest amounts of the tied bank rows, the same as the full group's first ${CAP.posted}  [red if: the candidates before the sums stop at the limit without their ties]`, async () => {
    const all = await found(w.manager, { q: WORD, group: 'posted' });
    const top = await found(w.manager, { q: WORD });
    expect(top.posted.length).toBe(CAP.posted);
    expect(top.posted.map(key)).toEqual(ordered(all.posted).slice(0, CAP.posted));
    expect(top.posted.slice(5).map((r) => [r.kind, r.postedDate]), 'rows 6 to 8 are tied bank rows').toEqual([['bank', BANK], ['bank', BANK], ['bank', BANK]]);
    expect(top.totals.posted).toBe(28);
  });
});
