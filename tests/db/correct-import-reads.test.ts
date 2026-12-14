// POLY-219: what Posted reads after an import correction (ruling §5, §6, §8.6, §8.7; seceng SC8, H2, Q5; T-36). The real Transactions page load,
// as posting-list.test.ts runs it. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world, plantRange } from './helpers/feeds';
import { must } from './helpers/pg';
import { custodialOf, entry, handPost, providerAccountOf, raw, type Raw, type User, type World } from './helpers/posting';
import { line } from './helpers/manual';
import { bankTotal, correctImportRoute, importBody, postedImport } from './helpers/import-correct';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(async () => { await disconnect(); });

type As = 'owner' | 'manager' | 'viewer';
async function load(x: World, as: As): Promise<any> {
  const { load: fn } = (await import('../../apps/web/src/routes/transactions/+page.server.ts')) as any;
  const user: User = x[as];
  const data = await fn({
    locals: { handle: user.handle },
    parent: async () => ({ current: x.e, switcher: [{ id: x.e, name: 'E', type: 'trust', role: as }] }),
    url: new URL('https://app.qa.test/transactions'),
    cookies: { get: () => undefined }, params: {}, depends: () => {}, setHeaders: () => {},
  });
  return data.review === null ? null : await data.review;
}
const postedOf = (review: any, r: Raw) => review.posted.find((x: any) => x.rawTransactionId === r.id);

describe('a corrected imported row on Posted (§5, §8.6)', () => {
  it('carries R\'s entryId and Journal ID, corrected true, the trail with E as the original and its reversal; E\'s number is on no row; postedBy is the corrector  [red if: stale rows, or the trail missing]', async () => {
    const E = await postedImport(w, 1);
    const eNo = entry(db, E.entry).number;
    const a = await correctImportRoute(w, w.owner, E.entry, importBody([line(w.suspense, 'debit', bankTotal(E.rows))]));
    expect(a.status, a.text).toBe(201);
    const review = await load(w, 'manager');
    const row = postedOf(review, E.rows[0]!);
    expect(row).toMatchObject({ kind: 'imported', entryId: a.body.replacement.entryId, journalNumber: entry(db, a.body.replacement.entryId).number, corrected: true, correctable: 'yes', postedBy: { kind: 'member', name: w.owner.name } });
    expect(row.trail.map((t: any) => [t.journalNumber, t.role])).toEqual(expect.arrayContaining([[eNo, 'original'], [entry(db, a.body.reversal.entryId).number, 'reversal']]));
    expect(row.trail.find((t: any) => t.role === 'original').postedBy).toEqual({ kind: 'member', name: w.manager.name });
    expect(review.posted.filter((x: any) => x.journalNumber === eNo)).toEqual([]);
  });
  it('bankLines are E\'s locked lines read from the journal: path, side, a positive two-decimal amount, the bank memo; never the raw payload  [red if: assembled from sibling rows or the payload (T-36)]', async () => {
    const r = raw(w, { amount: '-61.40', payee: 'Payload Diner', payload: { source: 'qa', secret_field: 'qa-payload-only-marker' } });
    const E = await handPost(w, w.manager, [r], [{ account: w.cash, amount: '-61.40' }, { account: w.expenses, amount: '61.40' }]);
    expect(E.entry).toBeTruthy();
    const row = postedOf(await load(w, 'manager'), r);
    expect(row.bankLines).toHaveLength(1);
    expect(row.bankLines[0]).toMatchObject({ side: 'credit', amount: '61.40' });
    expect(Object.keys(row.bankLines[0]).sort()).toEqual(['amount', 'memo', 'path', 'side']);
    expect(row.lines.map((l: any) => [l.accountId, l.amount])).toEqual([[w.expenses, '61.40']]);
    expect(JSON.stringify(row)).not.toContain('qa-payload-only-marker');
  });
  it('a grouped entry: each of its rows carries the entry\'s every bank line, from the entry, not from the rows loaded  [red if: cutAtLimit or sibling rows assemble bankLines]', async () => {
    const E = await postedImport(w, 2, { amounts: ['-3.00', '-4.00'] });
    const review = await load(w, 'manager');
    for (const r of E.rows) expect(postedOf(review, r).bankLines.map((b: any) => b.amount).sort()).toEqual(['3.00', '4.00']);
  });
  it('correctable is "transfer" for an entry with no line off a custodial account, and "closed" when a bank line\'s account is inactive  [red if: either reads "yes"]', async () => {
    const x = await world(db);
    const sav = await custodialOf(db, x.e, x.owner.handle, 'savings', 'Bank Z');
    plantRange(db, x, { custodial: sav.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
    const pa = providerAccountOf(db, x.e, x.connection, sav.custodial, `sav-${sav.custodial}`);
    const out = raw(x, { amount: '-30.00' }), into = raw(x, { amount: '30.00', providerAccount: pa });
    await handPost(x, x.manager, [out, into], [{ account: x.cash, amount: '-30.00' }, { account: sav.account!, amount: '30.00' }]);
    const c = await postedImport(x, 1);
    const onSav = raw(x, { amount: '-5.00', providerAccount: pa });
    await handPost(x, x.manager, [onSav], [{ account: sav.account!, amount: '-5.00' }, { account: x.expenses, amount: '5.00' }]);
    must(`BEGIN; ALTER TABLE public.ledger_account DISABLE TRIGGER ledger_account_45_lifecycle; UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${sav.account}'; ALTER TABLE public.ledger_account ENABLE ALWAYS TRIGGER ledger_account_45_lifecycle; COMMIT;`, db);
    const review = await load(x, 'manager');
    expect(postedOf(review, out)).toMatchObject({ correctable: 'transfer', lines: [] });
    expect(postedOf(review, into).correctable, 'a transfer whose savings leg is now closed').toMatch(/^(transfer|closed)$/);
    expect(postedOf(review, onSav).correctable).toBe('closed');
    expect(postedOf(review, c.rows[0]!).correctable).toBe('yes');
  });
});

describe('a viewer\'s Posted data (Q5, SC8, §8.7)', () => {
  it('the same corrected row reads postedBy {kind:"manager"} at the row and in the trail; the page data holds no actorId and no member name at any depth  [red if: the trail carries who]', async () => {
    const E = await postedImport(w, 1);
    const a = await correctImportRoute(w, w.owner, E.entry, importBody([line(w.income, 'debit', bankTotal(E.rows))]));
    expect(a.status, a.text).toBe(201);
    const m = postedOf(await load(w, 'manager'), E.rows[0]!);
    expect(m.trail.length, 'the manager sees the trail (the control)').toBeGreaterThan(0);
    const review = await load(w, 'viewer');
    const v = postedOf(review, E.rows[0]!);
    expect(v.postedBy).toEqual({ kind: 'manager' });
    for (const t of v.trail) expect(t.postedBy).toEqual({ kind: 'manager' });
    const text = JSON.stringify(review);
    expect(text).not.toContain('actorId');
    for (const u of [w.owner, w.manager]) { expect(text).not.toContain(u.name); expect(text).not.toContain(u.id); }
  });
});
