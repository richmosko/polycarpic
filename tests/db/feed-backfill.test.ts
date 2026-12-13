// POLY-220 ruling §3.7 and Addendum 2 §7: migration 0055's backfill over entities that already exist. The chain is migrated to 0054, entities and
// accounts are planted through the product's own helpers, then 0055 runs through the real runner. A mutant copy of 0055 proves each postcondition
// check fires (a postcondition no plant can trip is not a check).
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';
import { custodialOf, one, providerAccountOf, raw, rowsOf, world } from './helpers/posting';
import { spansOf } from './helpers/feeds';

const MESSAGE = (n: number) => `POLY-220: backfill check ${n} failed`;

/** A database at 0054 and a migrations dir holding 0055 (optionally mutated); run() applies it. */
function at0054(mutate?: (sql: string) => string) {
  const dir = mkdtempSync(join(tmpdir(), 'poly220-mig-'));
  cpSync(REAL_MIGRATIONS, dir, { recursive: true });
  const full = journalOf(dir);
  const tags: string[] = full.entries.map((e: { tag: string }) => e.tag);
  const tag55 = tags.find((t) => t.startsWith('0055_'));
  expect(tag55, 'the chain has 0055').toBeDefined();
  setJournal(dir, { ...full, entries: full.entries.filter((e: { tag: string }) => e.tag < '0055') });
  const db = freshDb();
  const first = migrateCli(db, dir);
  expect(first.code, first.err + first.out).toBe(0);
  if (mutate) {
    const f = readdirSync(dir).find((x) => x === `${tag55}.sql`)!;
    const before = readFileSync(join(dir, f), 'utf8');
    const after = mutate(before);
    expect(after, 'the mutation changed 0055 (a no-op mutant proves nothing)').not.toBe(before);
    writeFileSync(join(dir, f), after);
  }
  return { db, run: () => { setJournal(dir, full); return migrateCli(db, dir); } };
}

type W = Awaited<ReturnType<typeof world>>;
const seedConn = (w: W, state: 'linked' | 'unlinking' | 'unlinked', health = 'ok', createdAt = '2026-01-10T12:00:00Z') => {
  const c = one(w.db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, link_health, created_at)
    VALUES ('${w.e}', 'fake', 'aggregator', '${w.owner.id}', '${health}', '${createdAt}') RETURNING id`);
  if (state !== 'linked') must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${c}'`, w.db);
  if (state === 'unlinked') must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${c}'`, w.db);
  return c;
};
let n = 0;
async function acct(w: W, connection: string, o: { rows?: string[]; tracked?: boolean; second?: boolean } = {}) {
  const t = `bf${++n}`;
  const c = await custodialOf(w.db, w.e, w.owner.handle, 'checking', `Bank ${t}`);
  const pa = providerAccountOf(w.db, w.e, connection, c.custodial, `pa-${t}`);
  if (o.tracked === false) must(`UPDATE public.provider_account SET tracked = false WHERE id = '${pa}'`, w.db);
  for (const d of o.rows ?? []) raw(w, { date: d, providerAccount: pa });
  return { ...c, pa };
}
const feedRows = (db: string, c: string) => rowsOf(db, `SELECT kind, starts_on::text, ends_on::text FROM public.custodial_feed_current WHERE custodial_account_id = '${c}' ORDER BY starts_on`);

describe('the backfill over the seeded world (ruling 3.7)', () => {
  let m: ReturnType<typeof at0054>;
  let w: W;
  const s: Record<string, { custodial: string; pa: string }> = {};
  let r: ReturnType<typeof migrateCli>;
  beforeAll(async () => {
    m = at0054();
    w = await world(m.db);
    const linked = seedConn(w, 'linked');
    const gone = seedConn(w, 'unlinked');
    s.fedLinked = await acct(w, linked, { rows: ['2026-02-03', '2026-02-20'] });
    s.fedUnlinked = await acct(w, gone, { rows: ['2026-02-05', '2026-03-09'] });
    s.joined = await acct(w, linked, { rows: ['2026-04-02'] });
    const second = providerAccountOf(m.db, w.e, linked, s.joined!.custodial, 'pa-second');
    raw(w, { date: '2026-03-15', providerAccount: second });
    s.unfed = { custodial: (await custodialOf(m.db, w.e, w.owner.handle, 'savings', 'Plain')).custodial, pa: '' };
    r = m.run();
  });
  it('the migration finishes', () => { expect(r.code, r.err + r.out).toBe(0); });
  it('fed + linked: one open backfilled range from the earliest raw row', () => {
    expect(feedRows(m.db, s.fedLinked!.custodial)).toEqual([['backfilled', '2026-02-03', null]]);
  });
  it('fed + unlinked: one range ended the day after the last row (E1 formula), half-open', () => {
    expect(feedRows(m.db, s.fedUnlinked!.custodial)).toEqual([['backfilled', '2026-02-05', '2026-03-10']]);
  });
  it('two providers on one account join into ONE range from the earliest row across both', () => {
    expect(spansOf(m.db, s.joined!.custodial)).toEqual([['2026-03-15', null]]);
  });
  it('an account with no provider account has no range (a negative control: the backfill does not invent feeds)', () => {
    expect(feedRows(m.db, s.unfed!.custodial)).toEqual([]);
  });
  it('the audit trail holds only custodial_feed started or ended kinds, never moved (the backfill moves nothing)', () => {
    const kinds = rowsOf(m.db, `SELECT DISTINCT kind FROM public.audit_event WHERE kind LIKE 'custodial_feed.%' ORDER BY 1`);
    expect(kinds.every((k) => ['custodial_feed.started', 'custodial_feed.ended'].includes(k[0]!))).toBe(true);
  });
});

describe('legitimate states backfill and the migration finishes (Addendum 2 section 7)', () => {
  let m: ReturnType<typeof at0054>;
  let w: W;
  const s: Record<string, { custodial: string; account: string | null; pa: string }> = {};
  let r: ReturnType<typeof migrateCli>;
  beforeAll(async () => {
    m = at0054();
    w = await world(m.db);
    const reauth = seedConn(w, 'linked', 'token_expired');
    const linked = seedConn(w, 'linked');
    const unlinking = seedConn(w, 'unlinking');
    const empty = seedConn(w, 'linked', 'ok', '2026-05-07T23:30:00Z'); // a UTC date that a local-time cast would move
    s.a = await acct(w, reauth, { rows: ['2026-02-02'] });
    s.b = await acct(w, linked, { rows: ['2026-02-04'], tracked: false });
    s.c = await acct(w, unlinking, { rows: ['2026-02-06', '2026-02-12'] });
    s.d = await acct(w, empty, {});
    r = m.run();
  });
  it('the migration finishes on all four', () => { expect(r.code, r.err + r.out).toBe(0); });
  it('(a) revoked or re-auth: open from the computed start', () => { expect(feedRows(m.db, s.a!.custodial)).toEqual([['backfilled', '2026-02-02', null]]); });
  it('(b) tracked = false: open', () => { expect(feedRows(m.db, s.b!.custodial)).toEqual([['backfilled', '2026-02-04', null]]); });
  it('(c) mid-unlink: ended by E1 (the day after the last row)', () => { expect(feedRows(m.db, s.c!.custodial)).toEqual([['backfilled', '2026-02-06', '2026-02-13']]); });
  it('(d) mapped with no rows: open from the UTC date of the connection created_at (23:30Z stays on its UTC day)', () => {
    expect(feedRows(m.db, s.d!.custodial)).toEqual([['backfilled', '2026-05-07', null]]);
  });
  it('(d) a raw row dated before its start, inserted after the migration, is held', () => {
    const row = raw(w, { date: '2026-05-01', providerAccount: s.d!.pa });
    expect(one(m.db, `SELECT app.feed_start_at('${w.e}', '${s.d!.custodial}', DATE '2026-05-01') IS NULL`)).toBe('t');
    expect(one(m.db, `SELECT status FROM public.raw_transaction WHERE id = '${row.id}'`), 'held, not posted').toBe('unposted');
  });
});

describe('check 3 extended: case (d) plus a live opening refuses (Addendum 2 section 7)', () => {
  it('the migration fails with POLY-220: backfill check 3 failed', async () => {
    const m = at0054();
    const w = await world(m.db);
    const d = await acct(w, seedConn(w, 'linked'), {});
    const e = one(m.db, `INSERT INTO public.journal_entry (entity_id, journal_number, posting_date, description, actor_kind, actor_id, source_ref, created_txid)
      VALUES ('${w.e}', 9001, DATE '2026-01-05', 'planted opening', 'user', '${w.owner.id}', 'opening', pg_current_xact_id()) RETURNING id`);
    must(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES
      ('${e}', '${w.e}', 1, '${d.account}', 'USD', 10, 10)`, m.db);
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(3));
    expect(r.err + r.out).toContain('23514');
  });
});

describe('each postcondition fires on a plant (mutant copies of 0055)', () => {
  it('check 6: an open range with no provider account on a linked connection (the unlinked case left open)', async () => {
    const m = at0054((sql) => sql.replace('CASE WHEN s.linked THEN NULL ELSE greatest(s.last_on + 1, s.start_on) END', 'NULL'));
    const w = await world(m.db);
    await acct(w, seedConn(w, 'unlinked'), { rows: ['2026-02-05'] });
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(6));
  });
  it('check 5: a raw row on a mapped provider account and no range (the backfill writes nothing)', async () => {
    const m = at0054((sql) => sql.replace('WHERE coalesce(least(x.raw_min, x.imp_min, x.adj_min), x.conn_min) IS NOT NULL', 'WHERE false'));
    const w = await world(m.db);
    await acct(w, seedConn(w, 'linked'), { rows: ['2026-02-05'] });
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(5));
  });
  it('check 3: a live manual line on a covered date of a locked account (a hand line the new lock would have refused)', async () => {
    const m = at0054();
    const w = await world(m.db);
    const a = await acct(w, seedConn(w, 'linked'), { rows: ['2026-02-05'] });
    const e = one(m.db, `INSERT INTO public.journal_entry (entity_id, journal_number, posting_date, description, actor_kind, actor_id, source_ref, created_txid)
      VALUES ('${w.e}', 9002, DATE '2026-02-10', 'planted hand line', 'user', '${w.owner.id}', 'manual', pg_current_xact_id()) RETURNING id`);
    must(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES
      ('${e}', '${w.e}', 1, '${a.account}', 'USD', 10, 10)`, m.db);
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(3));
  });
  it('a clean world passes every check (the positive control for the four above)', async () => {
    const m = at0054();
    const w = await world(m.db);
    await acct(w, seedConn(w, 'linked'), { rows: ['2026-02-05'] });
    const r = m.run();
    expect(r.code, r.err + r.out).toBe(0);
  });
});
