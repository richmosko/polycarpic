// POLY-220 Addendum 6 (process/cairn/reviews/POLY-220/addendum-6.md): linkedInfo.handSpans and opening.date. Each shape compares the whole span list.
// Spans are half-open [start, end) like the ranges; the opening is apart and never in `count`; an adjustment and a reversed manual line are never counted;
// no actor appears in the answer; a viewer reads the same spans.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { api, connect, disconnect } from './helpers/web-api';
import { world, type World } from './helpers/posting';
import { asUser, correctRoute, line, one, opened, posted, rowsOf } from './helpers/manual';
import { fedFrom, moveRoute, nextManager, plantRange, unfed, type Fed } from './helpers/feeds';
import { linkedInfo, type LinkedInfo } from '../../packages/ledger/src/custodial.ts';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const read = async (f: Fed, manager = true): Promise<LinkedInfo> => {
  const all = await asUser(manager ? w.manager : w.viewer, (_q, tx) => linkedInfo(tx, w.e, manager));
  const mine = all.find((c) => c.custodialId === f.custodial);
  expect(mine, `the card read has ${f.custodial}`).toBeTruthy();
  return mine!;
};
/** A manual entry on the account's locked ledger account, dated `date`. */
const hand = (f: Fed, date: string) => posted(w, [line(f.account, 'debit', '10.00'), line(w.income, 'credit', '10.00')], { date, description: `hand ${date}` });
const started = (f: Fed, start: string) => plantRange(db, w, { custodial: f.custodial, kind: 'started', start });
const ended = (f: Fed, start: string, end: string) => {
  const a = started(f, start);
  plantRange(db, w, { custodial: f.custodial, kind: 'ended', start, end, supersedes: a, feedId: a });
};
const adjust = (f: Fed, date: string) => api('POST', `/api/v1/entities/${w.e}/journal-entries`, { handle: w.manager.handle, body: { kind: 'adjustment', custodialAccountId: f.custodial, direction: 'increase', amount: '2.00', postingDate: date, reason: 'qa adjustment', offsetAccountId: null } });

describe('handSpans, whole, four shapes (Addendum 6)', () => {
  it('an unfed account: one null..null span holding every live manual entry, the latest by date', async () => {
    const f = await unfed(w);
    await hand(f, '2026-01-10');
    const b = await hand(f, '2026-02-05');
    const info = await read(f);
    expect(info.handSpans).toEqual([{ start: null, end: null, count: 2, latest: { date: '2026-02-05', journalNumber: b.journalNumber } }]);
    expect(info.opening).toBeNull();
  });
  it('a fed account with entries before its start: one leading span; the opening is apart, with its date, and not in count; an adjustment and a reversed line are not counted', async () => {
    const f = await unfed(w);
    const open = await opened(w, f.account, '100.00', '2026-01-01');
    await hand(f, '2026-01-10');
    await hand(f, '2026-02-05');
    const wrong = await hand(f, '2026-02-20');
    const fix = await correctRoute(w, w.manager, wrong.entryId, { kind: 'entry', postingDate: '2026-02-21', description: 'corrected', lines: [line(f.account, 'debit', '10.00'), line(w.income, 'credit', '10.00')] });
    expect(fix.status, fix.text).toBe(201);
    started(f, '2026-03-01');
    const adj = await adjust(f, '2026-03-05');
    expect(adj.status, adj.text).toBe(201);
    const replacement = one(db, `SELECT journal_number::text FROM public.journal_entry WHERE entity_id = '${w.e}' AND source_ref = 'manual' AND reverses_entry_id IS NULL AND posting_date = DATE '2026-02-21'`);
    const info = await read(f);
    expect(info.handSpans, 'three live entries: 01-10, 02-05 and the replacement; not the reversed original, its reversal, the adjustment or the opening').toEqual([
      { start: null, end: '2026-03-01', count: 3, latest: { date: '2026-02-21', journalNumber: replacement } },
    ]);
    expect(info.opening).toEqual({ entryId: open.entryId, journalNumber: open.journalNumber, date: '2026-01-01' });
    expect(one(db, `SELECT posting_date::text FROM public.journal_entry WHERE id = '${open.entryId}'`), 'opening.date is the entry date').toBe(info.opening!.date);
  });
  it('fed, ended and fed again: the leading span, then the planted empty span between the ranges, and none after the open one', async () => {
    const f = await unfed(w);
    const a = await hand(f, '2026-01-10');
    ended(f, '2026-03-01', '2026-04-01');
    started(f, '2026-05-01');
    const info = await read(f);
    expect(info.handSpans).toEqual([
      { start: null, end: '2026-03-01', count: 1, latest: { date: '2026-01-10', journalNumber: a.journalNumber } },
      { start: '2026-04-01', end: '2026-05-01', count: 0, latest: null },
    ]);
  });
  it('an ended account: a leading span and a trailing span with end null', async () => {
    const f = await unfed(w);
    const a = await hand(f, '2026-01-10');
    ended(f, '2026-03-01', '2026-04-01');
    const c = await hand(f, '2026-04-15');
    const info = await read(f);
    expect(info.handSpans).toEqual([
      { start: null, end: '2026-03-01', count: 1, latest: { date: '2026-01-10', journalNumber: a.journalNumber } },
      { start: '2026-04-01', end: null, count: 1, latest: { date: '2026-04-15', journalNumber: c.journalNumber } },
    ]);
  });
  it('a gap of zero days is not a span: two ranges that touch leave no span between them', async () => {
    const f = await unfed(w);
    ended(f, '2026-03-01', '2026-04-01');
    started(f, '2026-04-01');
    expect((await read(f)).handSpans).toEqual([{ start: null, end: '2026-03-01', count: 0, latest: null }]);
  });
});

describe('what the answer carries', () => {
  it('no actor appears in handSpans, and a viewer reads the same spans as a manager', async () => {
    const f = await unfed(w);
    await hand(f, '2026-01-10');
    started(f, '2026-03-01');
    const m = await read(f);
    const v = await read(f, false);
    expect(v.handSpans).toEqual(m.handSpans);
    const text = JSON.stringify(m.handSpans);
    for (const s of [w.manager.id, w.owner.id, w.manager.name, 'postedBy', 'posted_by', 'actor']) expect(text, `handSpans must not carry ${s}`).not.toContain(s);
    expect(Object.keys(m.handSpans[0]!).sort()).toEqual(['count', 'end', 'latest', 'start']);
    void rowsOf;
  });
});

// Addendum 6, the line under it: a viewer reads who moved a feed start as { kind: 'manager' }, with no actor id and no name.
describe('moves.by on the card read', () => {
  it('a manager reads the mover by name; a viewer reads { kind: manager } and no id or name is in their moves  [red until the build hides the actor from a viewer]', async () => {
    const f = await fedFrom(w, '2026-03-10');
    const mover = nextManager(w);
    const r = await moveRoute(w, mover.handle, f.custodial, { date: '2026-03-01', reason: 'Statement starts earlier' });
    expect(r.status, r.text).toBe(200);
    const m = await read(f);
    expect(m.moves).toHaveLength(1);
    expect(m.moves[0]!.by, 'a manager sees the member').toEqual({ kind: 'member', name: mover.name });
    const v = await read(f, false);
    expect(v.moves).toHaveLength(1);
    expect(v.moves[0]!.by).toEqual({ kind: 'manager' });
    const text = JSON.stringify(v); // the whole card read, not only the moves (Addendum 6 correction @ 24dc9e84)
    for (const x of [mover.id, mover.name]) expect(text, `a viewer's card read must not carry ${x}`).not.toContain(x);
    expect({ from: v.moves[0]!.from, to: v.moves[0]!.to, reason: v.moves[0]!.reason }).toEqual({ from: '2026-03-10', to: '2026-03-01', reason: 'Statement starts earlier' });
  });
});
