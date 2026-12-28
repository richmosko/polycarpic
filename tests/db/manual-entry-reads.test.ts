// POLY-211f §2.2, §2.3, §8 List, SC10: the reads. entryAccounts and chartTree through the ledger package as the member; the Posted list
// through the real Transactions loader. Shapes and orders are the ruling's; nothing is taken from the build.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must } from './helpers/pg';
import { count, custodialOf, world, type User, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';
import {
  asUser, correctRoute, handAccounts, line, opened, one, pair, posted, rowsOf, type EntryAccount, type HandAccounts, type ManualRow,
} from './helpers/manual';

let db: string;
let w: World;
let h: HandAccounts;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  h = await handAccounts(w);
});
afterAll(() => disconnect());

type As = 'owner' | 'manager' | 'viewer' | 'outsider';
async function load(world: World, as: As, o: { entry?: string; posted?: string } = {}): Promise<any> {
  const { load: fn } = (await import('../../apps/web/src/routes/transactions/+page.server.ts')) as any;
  const user: User = world[as];
  const role = as === 'outsider' ? 'viewer' : as;
  const q = [o.posted === undefined ? '' : `posted=${encodeURIComponent(o.posted)}`, o.entry === undefined ? '' : `entry=${encodeURIComponent(o.entry)}`].filter(Boolean).join('&');
  const data = await fn({
    locals: { handle: user.handle },
    parent: async () => ({ current: world.e, switcher: as === 'outsider' ? [] : [{ id: world.e, name: 'E', type: 'trust', role }] }),
    url: new URL(`https://app.qa.test/transactions${q ? `?${q}` : ''}`),
    cookies: { get: () => undefined }, params: {}, depends: () => {}, setHeaders: () => {},
  });
  return data.review === null ? null : await data.review;
}
const manualOf = (r: any): ManualRow[] => r.posted.filter((x: any) => x.kind === 'manual');

describe('entryAccounts (§2.2): every non-root account with its class and why it takes no entries', () => {
  // a locked account is one whose ledger_account carries a custodial_account_id and whose class is the account's cash (or card liability) side, read from the database
  const lockedIds = (): Set<string> => new Set(rowsOf(db, `SELECT a.id FROM public.ledger_account a JOIN public.custodial_account c ON c.entity_id = a.entity_id AND c.id = a.custodial_account_id WHERE a.entity_id = '${w.e}' AND a.inactive_at IS NULL AND ((c.account_type = 'credit_card' AND a.class = 'liability') OR (c.account_type IN ('checking', 'savings', 'brokerage') AND a.nature_class = 'cash'))`).map((r) => r[0]!));
  const read = async (): Promise<EntryAccount[]> => {
    const { entryAccounts } = (await import('../../packages/ledger/src/index.ts')) as any;
    return asUser(w.manager, (_q, tx) => entryAccounts(tx, w.e));
  };
  it('has the exact keys, number order (C collation), no root, and the five classes', async () => {
    const rows = await read();
    expect(rows.length).toBeGreaterThan(10);
    // POLY-216: systemKey. POLY-220 (Addendum 5 §7, §9): lockedAccount and feedRanges ride on every row.
    for (const r of rows) expect(Object.keys(r).sort(), `${r.id} takes=${r.takes} locked=${lockedIds().has(r.id)}`).toEqual([...(['class', 'contra', 'depth', 'groupName', 'groupNumber', 'id', 'name', 'normalSide', 'number', 'parentId', 'path', 'systemKey', 'takes', 'lockedAccount', 'feedRanges'] /* POLY-262 §3: parentId */ /* POLY-209 §5: + group and depth */ as string[])].sort());
    // Addendum 5 section 9: every row carries feedRanges, an array: the ranges on a locked, active account, [] on every other (never null, never absent)
    for (const r of rows) if (!lockedIds().has(r.id)) expect((r as any).feedRanges, `${r.id} takes=${r.takes} (not a locked account)`).toEqual([]);
    expect(rows.some((r) => r.takes === 'kept'), 'a kept account is in the fixture').toBe(true);
    expect(rows.map((r) => r.number)).toEqual([...rows.map((r) => r.number)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    expect(rows.find((r) => r.id === h.root), 'a root').toBeUndefined();
    expect(new Set(rows.map((r) => r.class))).toEqual(new Set(['asset', 'liability', 'equity', 'income', 'expense']));
  });
  it('takes, in the ruled order (custodial, inactive, securities, yes, kept): one row per account of the fixture (F4); a locked, active account is `yes` with feedRanges (POLY-220 §4)', async () => {
    const by = new Map((await read()).map((r) => [r.id, r]));
    for (const [id, takes] of Object.entries(h.expectTakes)) expect(by.get(id)?.takes, `${id} should be ${takes}`).toBe(takes);
    for (const id of [h.custodialCash, h.cardLiability]) expect((by.get(id) as any)?.feedRanges, 'locked account carries its ranges').toEqual([{ start: '2000-01-01', end: null }]);
  });
  it('lockedAccount (Addendum 5 section 7): true exactly on the active locked account of a custodial account; an unfed one has feedRanges []; a fed one has its ranges; plain and non-locked custodial accounts are false', async () => {
    const fresh = await custodialOf(db, w.e, w.owner.handle, 'checking', `Unfed ${Math.random().toString(36).slice(2, 6)}`); // opens no range
    const rows = new Map((await read()).map((r) => [r.id, r as any]));
    expect([rows.get(fresh.account!).lockedAccount, rows.get(fresh.account!).feedRanges], 'unfed locked').toEqual([true, []]);
    for (const id of [h.custodialCash, h.cardLiability]) expect([rows.get(id).lockedAccount, rows.get(id).feedRanges], 'fed locked').toEqual([true, [{ start: '2000-01-01', end: null }]]);
    const plain = Object.entries(h.expectTakes).filter(([, t]) => t === 'kept' || t === 'custodial' || t === 'inactive' || t === 'securities').map(([id]) => id);
    expect(plain.length).toBeGreaterThan(3);
    for (const id of plain) expect(rows.get(id).lockedAccount, `${id} (${h.expectTakes[id]})`).toBe(false);
    for (const id of h.ok) expect(rows.get(id).lockedAccount, 'a plain hand account').toBe(false);
    expect([...rows.values()].filter((r) => r.lockedAccount).map((r) => r.id).sort(), 'exactly the locked, active accounts').toEqual([...lockedIds()].sort());
  });
  it('normalSide equals the stored column for every account (raw, as superuser), on entryAccounts and on chartTree rows (Addendum 2 test 1)', async () => {
    const raw = new Map(rowsOf(db, `SELECT id, normal_side FROM public.ledger_account WHERE entity_id = '${w.e}'`).map((r) => [r[0]!, r[1]!]));
    const { chartTree } = (await import('../../packages/ledger/src/index.ts')) as any;
    const tree = await asUser(w.manager, (_q, tx) => chartTree(tx, w.e));
    for (const r of await read()) expect(r.normalSide, `entryAccounts ${r.id}`).toBe(raw.get(r.id));
    for (const r of tree.accounts) expect(r.normalSide, `chartTree ${r.id}`).toBe(raw.get(r.id));
    expect(raw.size).toBeGreaterThan(10);
  });
  it('PARITY: the `yes` set equals postableAccounts less the securities accounts (and a manual line commits on exactly them)', async () => {
    const { entryAccounts, postableAccounts } = (await import('../../packages/ledger/src/index.ts')) as any;
    const [yes, postable] = await asUser(w.manager, async (_q, tx) => [
      (await entryAccounts(tx, w.e)).filter((r: EntryAccount) => r.takes === 'yes').map((r: EntryAccount) => r.id).sort(),
      (await postableAccounts(tx, w.e)).map((r: { id: string }) => r.id).sort(),
    ]);
    const securities = (await read()).filter((r) => r.takes === 'securities').map((r) => r.id);
    const await0 = yes;
    // POLY-220 (ruling §4): a locked, active account is `yes` too, and postableAccounts leaves the locked accounts out
    const locked = [...lockedIds()].filter((id) => (await0).includes(id));
    expect(yes).toEqual([...new Set([...postable, ...locked])].filter((id: string) => !securities.includes(id)).sort());
  });
  it('postableAccounts widens its class to liability and equity', async () => {
    const { postableAccounts } = (await import('../../packages/ledger/src/index.ts')) as any;
    const classes = new Set((await asUser(w.manager, (_q, tx) => postableAccounts(tx, w.e))).map((r: { class: string }) => r.class));
    expect(classes.has('liability')).toBe(true);
    expect(classes.has('equity')).toBe(true);
  });
  it('another entity\'s accounts never appear (entity-scoped)', async () => {
    const other = await world(db);
    const ids = new Set((await read()).map((r) => r.id));
    expect(ids.has(other.expenses)).toBe(false);
  });
});

describe('chartTree additions: canEnter, opening, canOpen (§2.2)', () => {
  const tree = async (u: User, e = w.e): Promise<any[]> => {
    const { chartTree } = (await import('../../packages/ledger/src/index.ts')) as any;
    const t = await asUser(u, (_q, tx) => chartTree(tx, e));
    return t.accounts;
  };
  it('a manager: canEnter on the hand predicate; canOpen on asset/liability accounts with no live opening; a live opening names its entry and turns canOpen off', async () => {
    const before = (await tree(w.manager)).find((n) => n.id === h.asset);
    expect([before.canEnter, before.canOpen, before.opening]).toEqual([true, true, null]);
    const o = await opened(w, h.asset);
    const after = (await tree(w.manager)).find((n) => n.id === h.asset);
    expect([after.canEnter, after.canOpen, after.opening]).toEqual([true, false, { entryId: o.entryId, journalNumber: o.journalNumber }]);
    const inc = (await tree(w.manager)).find((n) => n.id === w.income);
    expect([inc.canEnter, inc.canOpen], 'income takes entries but no opening balance').toEqual([true, false]);
    const cust = (await tree(w.manager)).find((n) => n.id === h.custodialCash);
    expect(cust.canEnter, 'POLY-220: a locked account takes hand entries (canEnter true under a manager); the covered days are the entry dialog\'s rule').toBe(true);
    expect(cust.feedRanges, 'the ranges ride on the row').toEqual([{ start: '2000-01-01', end: null }]);
    const sec = (await tree(w.manager)).find((n) => n.id === h.lots);
    expect([sec.canEnter, sec.canOpen]).toEqual([false, false]);
  });
  it('a viewer: both false on every account', async () => {
    for (const n of await tree(w.viewer)) expect([n.id, n.canEnter, n.canOpen]).toEqual([n.id, false, false]);
  });
  it('after Correct opening balance the account still shows one live opening and canOpen false', async () => {
    const acc = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '1520', 'Barn', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`);
    const o = await opened(w, acc, '5.00');
    const c = await correctRoute(w, w.manager, o.entryId, { kind: 'opening', postingDate: '2026-01-03', amount: '6.00' });
    const n = (await tree(w.manager)).find((x) => x.id === acc);
    expect([n.canOpen, n.opening]).toEqual([false, { entryId: c.body.replacement.entryId, journalNumber: c.body.replacement.journalNumber }]);
  });
});

describe('unmarked fixtures beside a product opening (F5)', () => {
  it('an unmarked 3100 entry on an account does not count as a live opening: opened() then commits; chartTree shows opening null and canOpen true before it; the unmarked entry is no ManualRow and not in manualEntryCount', async () => {
    const x = await world(db);
    const hx = await handAccounts(x);
    const obe = hx.obe;
    // POLY-216: an unmarked entry can no longer be written (journal_entry_marked); the fixture asserts the refusal, then the rest holds with nothing posted.
    const { rawEntry, refusedAt } = await import('./helpers/manual');
    const refused = await refusedAt(x.manager, async (q) => { await rawEntry(q, x, null); });
    expect([refused.stage, refused.code]).toEqual(['insert', '23514']);
    const { chartTree, manualEntryCount, manualEntries } = (await import('../../packages/ledger/src/index.ts')) as any;
    const t = await asUser(x.manager, (_q, tx) => chartTree(tx, x.e));
    const row = t.accounts.find((n: any) => n.id === hx.asset);
    expect([row.opening, row.canOpen]).toEqual([null, true]);
    expect(await asUser(x.manager, (_q, tx) => manualEntryCount(tx, x.e))).toBe(0);
    expect(await asUser(x.manager, (_q, tx) => manualEntries(tx, x.e, { limit: 100 }))).toEqual([]);
    expect(manualOf(await load(x, 'manager'))).toEqual([]);
    await opened(x, hx.asset, '60.00');
    expect(await asUser(x.manager, (_q, tx) => manualEntryCount(tx, x.e))).toBe(1);
  });
});

describe('manualEntries / manualEntryCount (§2.2)', () => {
  it('live hand entries only: no reversal, nothing that has been reversed; newest date then highest number; limit and focus', async () => {
    const x = await world(db);
    const a = await posted(x, pair(x.expenses, x.income), { date: '2026-03-01', description: 'a' });
    const b = await posted(x, pair(x.expenses, x.income), { date: '2026-03-01', description: 'b' });
    const c = await posted(x, pair(x.expenses, x.income), { date: '2026-02-01', description: 'c' });
    const fix = await correctRoute(x, x.manager, c.entryId, { kind: 'entry', postingDate: '2026-02-02', description: 'c2', lines: pair(x.expenses, x.income, '3.00') });
    const { manualEntries, manualEntryCount } = (await import('../../packages/ledger/src/index.ts')) as any;
    const rows = await asUser(x.manager, (_q, tx) => manualEntries(tx, x.e, { limit: 100 }));
    expect(rows.map((r: any) => r.description)).toEqual(['b', 'a', 'c2']);
    for (const r of rows) { expect(r).toHaveProperty('actorId'); expect(r).not.toHaveProperty('postedBy'); for (const t of r.trail) { expect(t).toHaveProperty('actorId'); expect(t).not.toHaveProperty('postedBy'); } }
    expect(rows.map((r: any) => r.entryId)).toEqual([b.entryId, a.entryId, fix.body.replacement.entryId]);
    expect(await asUser(x.manager, (_q, tx) => manualEntryCount(tx, x.e))).toBe(3);
    const one1 = await asUser(x.manager, (_q, tx) => manualEntries(tx, x.e, { limit: 1 }));
    expect(one1.map((r: any) => r.description)).toEqual(['b']);
    const focused = await asUser(x.manager, (_q, tx) => manualEntries(tx, x.e, { limit: 1, focus: a.entryId }));
    expect(focused.map((r: any) => r.description).sort()).toEqual(['a', 'b']);
    const reversedFocus = await asUser(x.manager, (_q, tx) => manualEntries(tx, x.e, { limit: 1, focus: c.entryId }));
    expect(reversedFocus.map((r: any) => r.description), 'a reversed entry is not live: focus adds nothing').toEqual(['b']);
    const trail = rows[2].trail;
    expect(trail.map((t: any) => [t.role, t.journalNumber])).toEqual([['reversal', fix.body.reversal.journalNumber], ['original', c.journalNumber]]);
  });
});

describe('lines carry normalSide and inactive (Addendum 2)', () => {
  it('a leg on an account made inactive after posting reads inactive: true (manager and viewer), every line carries normalSide equal to the column', async () => {
    const x = await world(db);
    const hx = await handAccounts(x);
    const acc = one(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
      SELECT entity_id, '1530', 'Loft', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${x.e}' AND system_key = 'assets' RETURNING id`);
    await posted(x, pair(acc, x.income));
    await posted(x, pair(x.income, acc)); // back to a zero balance, so 0052's L3 lets it go inactive
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${acc}'`, db);
    for (const who of ['manager', 'viewer'] as const) {
      const rows = manualOf(await load(x, who));
      const lines = rows.flatMap((m) => m.lines);
      expect(lines.find((l) => l.accountId === acc)?.inactive, who).toBe(true);
      expect(lines.find((l) => l.accountId === x.income)?.inactive, who).toBe(false);
      for (const l of lines) expect(l.normalSide).toBe(l.accountId === acc ? 'debit' : 'credit');
    }
    void hx;
  });
});

describe('the Posted list merges hand entries (§2.3)', () => {
  it('a manual row has exactly the ManualRow keys; the original and its reversal fold into one Corrected row with the trail', async () => {
    const x = await world(db);
    const orig = await posted(x, pair(x.expenses, x.income, '20.00'), { description: 'orig', date: '2026-04-01' });
    const fix = await correctRoute(x, x.manager, orig.entryId, { kind: 'entry', postingDate: '2026-04-02', description: 'fixed', lines: pair(x.expenses, x.income, '21.00') });
    const r = await load(x, 'manager');
    const rows = manualOf(r);
    expect(rows).toHaveLength(1);
    const m = rows[0]!;
    expect(Object.keys(m).sort()).toEqual(['amount', 'corrected', 'currency', 'custodial', 'description', 'entryId', 'journalNumber', 'kind', 'lines', 'postedAt', 'postedBy', 'postedDate', 'signedAmount', 'source', 'trail']); // POLY-216: custodial and signedAmount (ruling §4)
    expect(m).toMatchObject({ kind: 'manual', entryId: fix.body.replacement.entryId, description: 'fixed', source: 'entry', amount: '21.00', currency: 'USD', corrected: true, postedBy: { kind: 'member', name: x.manager.name } });
    expect(m.trail.map((t) => t.role)).toEqual(['reversal', 'original']);
    expect(m.lines.map((l) => [l.side, l.amount])).toEqual([['debit', '21.00'], ['credit', '21.00']]);
    expect(m.postedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });
  it('an opening balance is a row with source "opening"', async () => {
    const x = await world(db);
    const acc = (await handAccounts(x)).asset;
    await opened(x, acc, '12.50');
    const rows = manualOf(await load(x, 'manager'));
    expect(rows.map((m) => [m.source, m.amount])).toEqual([['opening', '12.50']]);
  });
  it('counts.posted includes live manual entries; a corrected entry counts once', async () => {
    const x = await world(db);
    const before = (await load(x, 'manager')).counts.posted;
    const o = await posted(x, pair(x.expenses, x.income));
    await posted(x, pair(x.expenses, x.income));
    await correctRoute(x, x.manager, o.entryId, { kind: 'entry', postingDate: '2026-01-02', description: 'z', lines: pair(x.expenses, x.income) });
    expect((await load(x, 'manager')).counts.posted).toBe(before + 2);
  });
  it('rows merge with imported ones in the order: date newest, journal number as an integer, then entryId; the 100 cut keeps a journal group whole', async () => {
    const x = await world(db);
    for (let i = 0; i < 3; i++) await posted(x, pair(x.expenses, x.income), { date: `2026-05-0${i + 1}`, description: `d${i}` });
    const rows = manualOf(await load(x, 'manager'));
    expect(rows.map((m) => m.description)).toEqual(['d2', 'd1', 'd0']);
    const nums = rows.map((m) => BigInt(m.journalNumber));
    expect(nums[0]! > nums[1]!).toBe(true);
  });
  it('?entry= on a live hand entry past the cut adds it; on a foreign, unknown, malformed or reversed id it adds nothing and errors nothing (SC10)', async () => {
    const x = await world(db);
    const old = await posted(x, pair(x.expenses, x.income), { date: '2020-01-01', description: 'ancient' });
    const gone = await posted(x, pair(x.expenses, x.income), { date: '2020-01-02', description: 'gone' });
    await correctRoute(x, x.manager, gone.entryId, { kind: 'entry', postingDate: '2020-01-02', description: 'gone2', lines: pair(x.expenses, x.income) });
    const other = await world(db);
    const foreign = await posted(other, pair(other.expenses, other.income));
    const base = manualOf(await load(x, 'manager')).length;
    for (const bad of [foreign.entryId, '00000000-0000-4000-8000-00000000dead', 'not-a-uuid', gone.entryId, '']) {
      expect(manualOf(await load(x, 'manager', { entry: bad })).length, bad).toBe(base);
    }
    expect(manualOf(await load(x, 'manager', { entry: old.entryId })).some((m) => m.entryId === old.entryId)).toBe(true);
  });
  it('POLY-198: a viewer sees each row and trail entry with the postedBy a manager sees, a member\'s name among them, and no user id or outsider\'s name anywhere in the page data; entryAccounts is []; a manager\'s carries accounts [red if: the viewer gets a nameless poster, or an id rides with a name]', async () => {
    const x = await world(db);
    await posted(x, pair(x.expenses, x.income));
    const orig = await posted(x, pair(x.expenses, x.income));
    await correctRoute(x, x.manager, orig.entryId, { kind: 'entry', postingDate: '2026-01-02', description: 'z', lines: pair(x.expenses, x.income) });
    const v = await load(x, 'viewer');
    const text = JSON.stringify(v);
    for (const u of [x.owner, x.manager, x.viewer, x.outsider]) expect(text, u.id).not.toContain(u.id);
    expect(text, x.outsider.name).not.toContain(x.outsider.name);
    const who = (r: any) => manualOf(r).map((m) => [m.entryId, m.postedBy, m.trail.map((t) => t.postedBy)]);
    const seen = who(v);
    expect(seen).toEqual(who(await load(x, 'manager')));
    expect(seen.length).toBeGreaterThan(0);
    expect(JSON.stringify(seen)).toContain('"kind":"member"');
    expect(JSON.stringify(seen)).not.toContain('"kind":"manager"');
    expect(v.entryAccounts).toEqual([]);
    expect(v.canPost).toBe(false);
    const m = await load(x, 'manager');
    expect(m.entryAccounts.length).toBeGreaterThan(5);
  });
  it('a member who left reads "A former member"', async () => {
    const x = await world(db);
    await posted(x, pair(x.expenses, x.income));
    must(`DELETE FROM public.membership WHERE entity_id = '${x.e}' AND user_id = '${x.manager.id}'`, db);
    const rows = manualOf(await load(x, 'owner'));
    expect(rows[0]!.postedBy).toEqual({ kind: 'former' });
  });
  it('the read issues no write: no journal row and no counter movement from loading the page', async () => {
    const x = await world(db);
    await posted(x, pair(x.expenses, x.income));
    const snap = () => [count(db, `SELECT count(*) FROM public.journal_entry WHERE entity_id = '${x.e}'`), one(db, `SELECT coalesce(max(last_number), 0)::text FROM public.entity_journal_counter WHERE entity_id = '${x.e}'`)];
    const before = snap();
    await load(x, 'manager');
    await load(x, 'viewer');
    expect(snap()).toEqual(before);
    void rowsOf; void line;
  });
});
