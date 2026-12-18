// POLY-226: each dashboard row's balance series and when its account was last fed, through @poly/ledger as each member, and at the page.
// Seam: process/cairn/reviews/POLY-226/seam.md. Drawn truth: DESIGN 5.2 (#book, #rows). Expected figures are worked out here from the
// fixture, and every series point is also checked against direct SQL as superuser; nothing is taken from the build.
//
// Fixture (one fedWorld w, its own Trust; asOf 2026-03-10, so '1m' is 2026-02-10..2026-03-10, 29 days, and '1y' is 2025-03-10..2026-03-10 monthly):
//   checking (w.cash)      +1000.00 2026-01-05, -84.20 2026-02-20, +50.00 2026-03-20 (after asOf)     imports
//   brokerage Broker Z     cash +500.00 2026-02-25 (import); marketable +300.00 2026-02-05 (hand, guards off)
//   savings Bank Q         no line at all (an account with no history)
//   savings Bank T         +5000.00 2026-03-10 (one point: nothing to draw, the slot kept)
//   card Card Co           -12.00 2026-02-15, -30.00 2026-03-01 (owed 12, then 42)                       imports
//   "store card"           25.00 owed 2026-03-07 (hand, made through the account route under Credit cards)
// Feeds (each on its own connection, so its batches are its own):
//   Fresh      done 2026-03-08T09:00Z, done 2026-03-09T22:10Z (inserted first), running started after   -> 22:10, no attention
//   Failed     done 2026-03-09T22:10Z, then failed 2026-03-10T06:00Z                                    -> 22:10, attention
//   Expired    done 2026-03-09T22:10Z, link_health token_expired                                        -> 22:10, attention
//   Never      no batch                                                                                 -> null ("Not fed yet")
//   OnlyFailed one failed batch                                                                         -> null, attention
//   Ended      range ended 2026-02-28 on a connection with a done batch                                 -> absent
//   HandKept   range with no connection                                                                 -> absent
//   NoRange    no range at all (added by hand)                                                          -> absent
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connectionIn, fedWorld, plantRange } from './helpers/feeds';
import { HAND_GUARDS_OFF, HAND_GUARDS_ON } from './helpers/hand-guards';
import { pair, posted } from './helpers/manual';
import { must } from './helpers/sql';
import { asUser, custodialOf, handPost, one, providerAccountOf, raw, type User, type World } from './helpers/posting';
import { api, connect, disconnect } from './helpers/web-api';
import { otherEntityOf, type Other } from './helpers/dashboard';

const AS_OF = '2026-03-10';
let db: string;
let w: World;
let b: World;
let o: Other;
const id: Record<string, string> = {};
const acct: Record<string, string> = {};

const L = async (): Promise<any> => (await import('../../packages/ledger/src/index.ts')) as any;

/** A batch on `connection`, as the importer leaves it. */
function batch(world: World, connection: string, status: 'done' | 'failed' | 'running', started: string, finished: string | null): void {
  must(`INSERT INTO public.import_batch (entity_id, connection_id, status, started_at, finished_at, range_from, range_to, failure_code)
    VALUES ('${world.e}', '${connection}', '${status}', TIMESTAMPTZ '${started}', ${finished ? `TIMESTAMPTZ '${finished}'` : 'NULL'}, DATE '2026-01-01', DATE '2026-03-10', ${status === 'failed' ? "'internal'" : 'NULL'})`, db);
}
/** A savings custodial whose current feed version is on a new linked connection; returns [custodial, connection]. */
async function fedOn(world: World, name: string): Promise<[string, string]> {
  const c = await custodialOf(db, world.e, world.owner.handle, 'savings', name);
  const conn = connectionIn(world, 'linked');
  const pa = providerAccountOf(db, world.e, conn, c.custodial, `qa-226-${name.replace(/\W/g, '').toLowerCase()}`);
  plantRange(db, world, { custodial: c.custodial, kind: 'backfilled', start: '2000-01-01', actor: null, provider: { connection: conn, providerAccount: pa } });
  return [c.custodial, conn];
}

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await fedWorld(db);
  // the world's own connection carries a done batch at now() (helpers/posting.ts): no fed account here is on it
  const brk = await custodialOf(db, w.e, w.owner.handle, 'brokerage', 'Broker Z');
  const savQ = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank Q');
  const savT = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Bank T');
  const card = await custodialOf(db, w.e, w.owner.handle, 'credit_card', 'Card Co');
  for (const c of [brk, savQ, savT, card]) plantRange(db, w, { custodial: c.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
  Object.assign(id, { checking: w.custodial, brokerage: brk.custodial, savQ: savQ.custodial, savT: savT.custodial, card: card.custodial });
  Object.assign(acct, { checking: w.cash, brkCash: brk.account!, savQ: savQ.account!, savT: savT.account!, card: card.account! });
  const { subAccountFor, postEntry } = await L();
  acct.marketable = await asUser(w.owner, (_q, tx) => subAccountFor(tx, brk.custodial, 'marketable'));

  const brkPa = providerAccountOf(db, w.e, w.connection, brk.custodial, 'qa-226-brk');
  const savTPa = providerAccountOf(db, w.e, w.connection, savT.custodial, 'qa-226-savt');
  const cardPa = providerAccountOf(db, w.e, w.connection, card.custodial, 'qa-226-card');
  const imp = async (amount: string, date: string, bank: string, other: string, pa?: string) => {
    const r = raw(w, { amount, date, payee: 'QA', ...(pa ? { providerAccount: pa } : {}) });
    const neg = amount.startsWith('-');
    await handPost(w, w.manager, [r], [{ account: bank, amount }, { account: other, amount: neg ? amount.slice(1) : `-${amount}` }]);
  };
  await imp('1000.00', '2026-01-05', w.cash, w.income);
  await imp('-84.20', '2026-02-20', w.cash, w.expenses);
  await imp('50.00', '2026-03-20', w.cash, w.income);
  await imp('500.00', '2026-02-25', brk.account!, w.income, brkPa);
  await imp('5000.00', '2026-03-10', savT.account!, w.income, savTPa);
  await imp('-12.00', '2026-02-15', card.account!, w.expenses, cardPa);
  await imp('-30.00', '2026-03-01', card.account!, w.expenses, cardPa);
  const made = await api('POST', `/api/v1/entities/${w.e}/accounts`, { handle: w.manager.handle, body: { parentId: one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'credit_cards'`), name: 'store card' } });
  expect(made.status, made.text).toBe(201);
  acct.store = made.body.id;
  await posted(w, pair(w.expenses, acct.store!, '25.00'), { date: '2026-03-07', description: 'Store card purchase' });
  must(HAND_GUARDS_OFF, db);
  try {
    await asUser(w.manager, (_q, tx) => postEntry(tx, { entityId: w.e, postingDate: '2026-02-05', description: 'qa hand', sourceRef: 'manual', lines: [
      { accountId: acct.marketable, currency: 'USD', nativeAmount: '300.00', baseAmount: '300.00' },
      { accountId: w.income, currency: 'USD', nativeAmount: '-300.00', baseAmount: '-300.00' }] }));
  } finally {
    must(HAND_GUARDS_ON, db);
  }

  // feeds
  let conn: string;
  [id.fresh, conn] = await fedOn(w, 'Fresh');
  batch(w, conn, 'done', '2026-03-09T22:00:00Z', '2026-03-09T22:10:00Z');
  batch(w, conn, 'done', '2026-03-08T08:50:00Z', '2026-03-08T09:00:00Z');
  batch(w, conn, 'running', '2026-03-10T06:00:00Z', null);
  [id.failed, conn] = await fedOn(w, 'Failed');
  batch(w, conn, 'done', '2026-03-09T22:00:00Z', '2026-03-09T22:10:00Z');
  batch(w, conn, 'failed', '2026-03-10T05:55:00Z', '2026-03-10T06:00:00Z');
  [id.expired, conn] = await fedOn(w, 'Expired');
  batch(w, conn, 'done', '2026-03-09T22:00:00Z', '2026-03-09T22:10:00Z');
  must(`UPDATE public.provider_connection SET link_health = 'token_expired' WHERE id = '${conn}'`, db);
  [id.never] = await fedOn(w, 'Never');
  [id.onlyFailed, conn] = await fedOn(w, 'OnlyFailed');
  batch(w, conn, 'failed', '2026-03-09T05:55:00Z', '2026-03-09T06:00:00Z');
  {
    const c = await custodialOf(db, w.e, w.owner.handle, 'savings', 'Ended');
    const cn = connectionIn(w, 'linked');
    const pa = providerAccountOf(db, w.e, cn, c.custodial, 'qa-226-ended');
    plantRange(db, w, { custodial: c.custodial, kind: 'backfilled', start: '2000-01-01', end: '2026-02-28', actor: null, provider: { connection: cn, providerAccount: pa } });
    batch(w, cn, 'done', '2026-03-09T22:00:00Z', '2026-03-09T22:10:00Z');
    id.ended = c.custodial;
  }
  id.handKept = (await custodialOf(db, w.e, w.owner.handle, 'savings', 'HandKept')).custodial;
  plantRange(db, w, { custodial: id.handKept, kind: 'backfilled', start: '2000-01-01', actor: null });
  id.noRange = (await custodialOf(db, w.e, w.owner.handle, 'savings', 'NoRange')).custodial;

  // seceng F1: w's members also hold X; X gets a fed account of its own with a canary time, so a leak of X into w's read is plain.
  o = await otherEntityOf(db, w);
  [id.xFed, conn] = await fedOn(o.x, 'XOTHER Fed');
  batch(o.x, conn, 'done', '2026-03-09T21:07:00Z', '2026-03-09T21:07:31Z');
  // b: a world with no user in common with w, for the page's seat rule; its fed account's time is a canary too
  b = await fedWorld(db);
  [id.bFed, conn] = await fedOn(b, 'BCANARY Fed');
  batch(b, conn, 'done', '2026-03-09T20:03:00Z', '2026-03-09T20:03:47Z');
}, 300_000);
afterAll(() => disconnect());

type Point = { date: string; book: string };
const series = async (u: User, range: '1m' | '1y', e = w.e, asOf = AS_OF): Promise<{ key: string; points: Point[] }[]> => {
  const { rowSeries } = await L();
  return asUser(u, (_q, tx) => rowSeries(tx, e, asOf, range));
};
const fed = async (u: User, e = w.e): Promise<{ custodialId: string; lastFedAt: string | null; attention: boolean }[]> => {
  const { lastFed } = await L();
  return asUser(u, (_q, tx) => lastFed(tx, e));
};
const byKey = <T extends { key: string }>(xs: T[]) => new Map(xs.map((x) => [x.key, x]));

/** The oracle: the account's signed line sum dated on or before `d`, by direct SQL as superuser (negated for owed). */
const sqlBook = (account: string, d: string, owed = false): string =>
  one(db, `SELECT (${owed ? '-' : ''}coalesce(sum(l.base_amount), 0))::numeric(24,4)::text FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id
    WHERE l.entity_id = '${w.e}' AND l.account_id = '${account}' AND e.posting_date <= DATE '${d}'`);
const days = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let t = new Date(`${from}T00:00:00Z`); t.toISOString().slice(0, 10) <= to; t.setUTCDate(t.getUTCDate() + 1)) out.push(t.toISOString().slice(0, 10));
  return out;
};
const D4 = /^-?\d+\.\d{4}$/;

describe('rowSeries: which rows carry a series (DESIGN 5.2 Sparkline)', () => {
  it('cash-nature rows (keyed by custodial) and card rows (keyed by ledger account), the hand-made card included; nothing else', async () => {
    const keys = (await series(w.manager, '1m')).map((s) => s.key).sort();
    // the feed fixtures are savings custodials with a $0 cash account, which accountGroups lists under Cash: they carry a series too, with no point
    const feedRows = ['fresh', 'failed', 'expired', 'never', 'onlyFailed', 'ended', 'handKept', 'noRange'].map((k) => id[k]!);
    expect(keys).toEqual([id.checking, id.brokerage, id.savQ, id.savT, acct.card, acct.store, ...feedRows].sort());
    // every key is unique: the brokerage's cash row has a series, its marketable row none (a second entry under its custodial would be one)
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('no series is keyed by an investment leg or by any ledger account of a cash row', async () => {
    const keys = new Set((await series(w.manager, '1y')).map((s) => s.key));
    for (const k of [acct.marketable, acct.brkCash, acct.checking, acct.savQ]) expect(keys.has(k!), k).toBe(false);
  });
  it('the entry has exactly the keys key and points; each point exactly date and book, book at 4 places', async () => {
    for (const s of await series(w.manager, '1m')) {
      expect(Object.keys(s).sort()).toEqual(['key', 'points']);
      for (const p of s.points) {
        expect(Object.keys(p).sort()).toEqual(['book', 'date']);
        expect(p.book).toMatch(D4);
      }
    }
  });
});

describe('rowSeries 1m: a point a day over the hero range, starting where the account\'s history starts', () => {
  it('checking: 29 points 2026-02-10..2026-03-10; 1000.00 until 02-19, 915.80 from 02-20; the 03-20 line not counted', async () => {
    const s = byKey(await series(w.manager, '1m')).get(id.checking)!;
    const want = days('2026-02-10', '2026-03-10');
    expect(s.points.map((p) => p.date)).toEqual(want);
    expect(s.points.map((p) => p.book)).toEqual(want.map((d) => (d < '2026-02-20' ? '1000.0000' : '915.8000')));
    for (const p of s.points) expect(p.book, p.date).toBe(sqlBook(acct.checking!, p.date));
  });
  it('brokerage cash row: opened inside the range, so its points start 2026-02-25 (14 points, 500.00), no leading zeros', async () => {
    const s = byKey(await series(w.manager, '1m')).get(id.brokerage)!;
    expect(s.points.map((p) => p.date)).toEqual(days('2026-02-25', '2026-03-10'));
    expect(new Set(s.points.map((p) => p.book))).toEqual(new Set(['500.0000']));
  });
  it('card row: owed, positive: 12.00 from 02-15, 42.00 from 03-01 (24 points), equal to the negated SQL sum', async () => {
    const s = byKey(await series(w.manager, '1m')).get(acct.card)!;
    const want = days('2026-02-15', '2026-03-10');
    expect(s.points.map((p) => p.date)).toEqual(want);
    expect(s.points.map((p) => p.book)).toEqual(want.map((d) => (d < '2026-03-01' ? '12.0000' : '42.0000')));
    for (const p of s.points) expect(p.book, p.date).toBe(sqlBook(acct.card!, p.date, true));
  });
  it('the hand-made store card: owed 25.00 from 03-07 (4 points)', async () => {
    const s = byKey(await series(w.manager, '1m')).get(acct.store!)!;
    expect(s.points).toEqual(days('2026-03-07', '2026-03-10').map((date) => ({ date, book: '25.0000' })));
  });
  it('an account with no history has no point; one first fed on asOf has exactly one', async () => {
    const m = byKey(await series(w.manager, '1m'));
    expect(m.get(id.savQ)!.points).toEqual([]);
    expect(m.get(id.savT)!.points).toEqual([{ date: AS_OF, book: '5000.0000' }]);
  });
});

describe('rowSeries 1y: a point a month', () => {
  it('checking: 2026-01-10 1000.00, 2026-02-10 1000.00, 2026-03-10 915.80 (no point before its first line on 01-05)', async () => {
    const s = byKey(await series(w.manager, '1y')).get(id.checking)!;
    expect(s.points).toEqual([{ date: '2026-01-10', book: '1000.0000' }, { date: '2026-02-10', book: '1000.0000' }, { date: '2026-03-10', book: '915.8000' }]);
  });
  it('every point of every row is a date of netWorthSeries\' 1y range, in order', async () => {
    const { netWorthSeries } = await L();
    const dates = (await asUser(w.manager, (_q, tx) => netWorthSeries(tx, w.e, AS_OF, '1y'))).map((p: any) => p.date);
    for (const s of await series(w.manager, '1y')) {
      const got = s.points.map((p) => p.date);
      expect(got, s.key).toEqual(dates.slice(dates.length - got.length));
    }
  });
  it('the brokerage cash row has one point (2026-03-10), the card one too (its first line, 02-15, is after 02-10): owed 42.00 on 03-10', async () => {
    const m = byKey(await series(w.manager, '1y'));
    expect(m.get(id.brokerage)!.points).toEqual([{ date: '2026-03-10', book: '500.0000' }]);
    expect(m.get(acct.card)!.points).toEqual([{ date: '2026-03-10', book: '42.0000' }]);
  });
});

describe('lastFed: the last batch that finished well, for the feed that now fills the account', () => {
  it('lists exactly the accounts whose current feed version has a connection', async () => {
    const keys = (await fed(w.manager)).map((f) => f.custodialId).sort();
    expect(keys).toEqual([id.fresh, id.failed, id.expired, id.never, id.onlyFailed].sort());
  });
  it('an account added by hand, kept by hand, or whose feed ended has no entry; nor any account fed only by a range without a connection', async () => {
    const keys = new Set((await fed(w.manager)).map((f) => f.custodialId));
    for (const k of ['noRange', 'handKept', 'ended', 'checking', 'brokerage', 'card']) expect(keys.has(id[k]!), k).toBe(false);
  });
  it('each entry has exactly custodialId, lastFedAt, attention', async () => {
    for (const f of await fed(w.manager)) expect(Object.keys(f).sort()).toEqual(['attention', 'custodialId', 'lastFedAt']);
  });
  it('Fresh: the latest done batch by finish time (22:10, inserted before an earlier one), a running batch after it moves nothing', async () => {
    const f = (await fed(w.manager)).find((x) => x.custodialId === id.fresh)!;
    expect(f).toEqual({ custodialId: id.fresh, lastFedAt: '2026-03-09T22:10:00.000Z', attention: false });
  });
  it('Failed: a later failed batch never makes the row look fresh, and it asks for attention', async () => {
    const f = (await fed(w.manager)).find((x) => x.custodialId === id.failed)!;
    expect(f).toEqual({ custodialId: id.failed, lastFedAt: '2026-03-09T22:10:00.000Z', attention: true });
  });
  it('Expired: a connection whose link needs attention says so, its last fed time unchanged', async () => {
    const f = (await fed(w.manager)).find((x) => x.custodialId === id.expired)!;
    expect(f).toEqual({ custodialId: id.expired, lastFedAt: '2026-03-09T22:10:00.000Z', attention: true });
  });
  it('Never: linked and not yet run reads null (Not fed yet), no attention; OnlyFailed: null, with attention', async () => {
    const all = await fed(w.manager);
    expect(all.find((x) => x.custodialId === id.never)).toEqual({ custodialId: id.never, lastFedAt: null, attention: false });
    expect(all.find((x) => x.custodialId === id.onlyFailed)).toEqual({ custodialId: id.onlyFailed, lastFedAt: null, attention: true });
  });
});

describe('seats: owner, manager and viewer read the same; a person without a seat reads neither', () => {
  it('owner and viewer read what the manager reads, for both reads and both ranges', async () => {
    for (const r of ['1m', '1y'] as const) {
      const m = await series(w.manager, r);
      expect(await series(w.viewer, r), r).toEqual(m);
      expect(await series(w.owner, r), r).toEqual(m);
    }
    const f = await fed(w.manager);
    expect(await fed(w.viewer)).toEqual(f);
    expect(await fed(w.owner)).toEqual(f);
  });
  it('the outsider reads [] for both, never an error (row-level security)', async () => {
    expect(await series(w.outsider, '1m')).toEqual([]);
    expect(await series(w.outsider, '1y')).toEqual([]);
    expect(await fed(w.outsider)).toEqual([]);
  });
});

describe('F1 (seceng): a member of two entities reads only the one asked for', () => {
  it('w\'s reads name no account of X and carry no X time, for every member', async () => {
    const xAccounts = new Set([...o.accounts, o.card, o.savings, o.x.custodial, id.xFed]);
    for (const who of ['owner', 'manager', 'viewer'] as const) {
      for (const s of await series(w[who], '1m')) expect(xAccounts.has(s.key), `${who} ${s.key}`).toBe(false);
      const f = await fed(w[who]);
      for (const x of f) expect(xAccounts.has(x.custodialId), `${who} ${x.custodialId}`).toBe(false);
      expect(JSON.stringify(f), who).not.toContain('21:07');
    }
  });
  it('the control: the same member reading X gets X\'s card series and X\'s fed account (the seat is live, so the case above can fail)', async () => {
    const xs = await series(w.manager, '1m', o.x.e);
    expect(xs.length).toBeGreaterThan(0);
    expect(xs.every((s) => o.accounts.includes(s.key) || [o.x.custodial, o.savings, id.xFed].includes(s.key)), 'every key is X\'s').toBe(true);
    expect(await fed(w.manager, o.x.e)).toEqual([{ custodialId: id.xFed, lastFedAt: '2026-03-09T21:07:31.000Z', attention: false }]);
  });
});

describe('refusals: a bad id, date or range throws LedgerInputError with its code', () => {
  it.each([
    ['rowSeries', 'not-a-uuid', AS_OF, '1m', 'bad_id'],
    ['rowSeries', '00000000-0000-0000-0000-000000000000', '2026-02-30', '1m', 'bad_date'],
    ['rowSeries', '00000000-0000-0000-0000-000000000000', AS_OF, '5y', 'bad_range'],
    ['lastFed', 'not-a-uuid', null, null, 'bad_id'],
  ])('%s(%s, %s, %s) -> %s', async (fn, e, asOf, range, code) => {
    const lib = await L();
    const call = fn === 'rowSeries' ? (tx: any) => lib.rowSeries(tx, e, asOf, range) : (tx: any) => lib.lastFed(tx, e);
    const err = await asUser(w.manager, (_q, tx) => call(tx)).then(() => null, (x: unknown) => x);
    expect(err).toBeInstanceOf(lib.LedgerInputError);
    expect((err as any).code).toBe(code);
  });
});

// ---- the page: the real layout load then the dashboard load, as dashboard-page.test.ts runs them --------------------------------------------
async function settle(v: unknown): Promise<unknown> {
  if (v instanceof Promise) return settle(await v);
  if (Array.isArray(v)) return Promise.all(v.map(settle));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await settle(x)])));
  return v;
}
async function visit(u: User, entity: string): Promise<{ layout: any; page: any; wire: string }> {
  const { load: layoutLoad } = (await import('../../apps/web/src/routes/+layout.server.ts')) as any;
  const { load: pageLoad } = (await import('../../apps/web/src/routes/dashboard/+page.server.ts')) as any;
  const { ENTITY_HINT } = await import('../../apps/web/src/lib/shell/shell-data.ts');
  const event = {
    locals: { handle: u.handle, session: { user: { id: u.id, name: u.name, image: null }, expiresAt: new Date(Date.now() + 3_600_000) } },
    url: new URL(`https://app.qa.test/dashboard?entity=${entity}`),
    cookies: { get: (name: string) => (name === ENTITY_HINT ? entity : undefined) }, params: {}, depends: () => {}, setHeaders: () => {},
  };
  const layout = await layoutLoad(event);
  const page = (await settle(await pageLoad({ ...event, parent: async () => layout }))) as any;
  return { layout, page, wire: JSON.stringify({ ...layout, ...page }) };
}
const rowsOf = (page: any): any[] => (page.dash?.accounts ?? []).flatMap((g: any) => g.accounts);

describe('the page carries both fields on each row (seam: AccountRowView.spark and .fed)', () => {
  it('B\'s manager at B\'s dashboard: the fed row carries B\'s canary time (the control for the seat cases below)', async () => {
    const v = await visit(b.manager, b.e);
    const row = rowsOf(v.page).find((r) => r.key === id.bFed);
    expect(row, 'B\'s fed savings is listed').toBeTruthy();
    expect(row.fed).toEqual({ at: '2026-03-09T20:03:47.000Z', stale: expect.any(Boolean), attention: false, text: expect.stringMatching(/^Fed \d+ days ago$/) });
    // the words are made on the server against the load's clock; the page data carries no clock, so two loads of one minute agree
    expect(v.page.dash).not.toHaveProperty('now');
    expect(v.wire).toContain('20:03:47');
  });
  it('every row has both keys; a cash or card row a spark with 1m and 1y, an investment row spark null; a row with no feed fed null', async () => {
    const v = await visit(w.manager, w.e);
    const groups = v.page.dash.accounts as any[];
    for (const g of groups) {
      for (const r of g.accounts) {
        expect(r, `${g.key} ${r.name}`).toHaveProperty('spark');
        expect(r, `${g.key} ${r.name}`).toHaveProperty('fed');
        if (g.key === 'cash' || g.key === 'credit_card') expect(Object.keys(r.spark).sort(), r.name).toEqual(['1m', '1y']);
        else expect(r.spark, `${g.key} ${r.name}`).toBeNull();
      }
    }
    const brkMarketable = groups.find((g) => g.key === 'marketable').accounts.find((r: any) => r.key === id.brokerage);
    expect(brkMarketable.spark).toBeNull();
    const checking = groups.find((g) => g.key === 'cash').accounts.find((r: any) => r.key === id.checking);
    expect(checking.fed, 'the world\'s checking range has no connection').toBeNull();
    const store = groups.find((g) => g.key === 'credit_card').accounts.find((r: any) => r.key === acct.store);
    expect(store.fed, 'a hand-made card has no fed line').toBeNull();
    expect(store.spark['1m'].length, 'but it has a series').toBeGreaterThan(0);
  });
});

describe('the seat rule at the page: a person without a seat gets neither field', () => {
  for (const who of ['owner', 'manager', 'viewer'] as const) {
    it(`w's ${who} asking for ?entity=<B> gets nothing of B's rows: no B key, no B fed time`, async () => {
      const v = await visit(w[who], b.e);
      expect(v.layout.current, 'never B').not.toBe(b.e);
      expect(v.wire).not.toContain(id.bFed);
      expect(v.wire).not.toContain('20:03:47');
      expect(v.wire).not.toContain(b.e);
    });
  }
  it('the outsider gets no dashboard rows, no series and no fed time of w', async () => {
    const v = await visit(w.outsider, w.e);
    expect(rowsOf(v.page)).toEqual([]);
    for (const k of [id.fresh, id.checking, acct.card, '22:10:00']) expect(v.wire, k).not.toContain(k);
  });
});
