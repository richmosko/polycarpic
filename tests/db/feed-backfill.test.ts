// POLY-220 ruling §3.7 and Addendum 2 §7: migration 0055's backfill over entities that already exist. The chain is migrated to 0054, entities and
// accounts are planted through the product's own helpers, then 0055 runs through the real runner. A mutant copy of 0055 proves each postcondition
// check fires (a postcondition no plant can trip is not a check).
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REAL_MIGRATIONS, freshDb, journalOf, migrateCli, setJournal } from './helpers/api';
import { must } from './helpers/pg';
import { randomUUID } from 'node:crypto';
import { one, rowsOf } from './helpers/posting';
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

// The world is planted in SQL: the web code at this commit already expects 0055's objects, so no route runs against a database at 0054.
type W = { db: string; e: string; owner: { id: string } };
const world = async (db: string): Promise<W> => {
  const owner = randomUUID();
  const e = randomUUID();
  // the entity's creator trigger reads the identity marker (app.tx_identity, keyed by the transaction), which is planted with triggers off
  must(`BEGIN; INSERT INTO public."user" (id, name, email) VALUES ('${owner}', 'Seed Owner', 'owner.${e.slice(0, 8)}@qa.test');
    SET LOCAL session_replication_role = replica;
    INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${owner}', NULL, 'session');
    SET LOCAL session_replication_role = origin;
    INSERT INTO public.entity (id, type_id, name, tax_classification, founding_owner_user_id)
      VALUES ('${e}', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'Backfill ${e.slice(0, 6)}', 'business_pass_through', '${owner}');
    COMMIT;`, db);
  return { db, e, owner: { id: owner } };
};
const rawAt = (w: W, connection: string, pa: string, date: string): void => {
  const batch = one(w.db, `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${w.e}', '${connection}', 'done', DATE '2026-01-01', DATE '2026-12-31', now()) RETURNING id`);
  must(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash)
    VALUES ('${w.e}', '${connection}', '${batch}', '${pa}', DATE '${date}', -5.0000, 'USD', 'Cafe', '', sha256(convert_to('${randomUUID()}', 'UTF8')))`, w.db);
};
const seedConn = (w: W, state: 'linked' | 'unlinking' | 'unlinked', health = 'ok', createdAt = '2026-01-10T12:00:00Z') => {
  const c = one(w.db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id, link_health, created_at)
    VALUES ('${w.e}', 'fake', 'aggregator', '${w.owner.id}', '${health}', '${createdAt}') RETURNING id`);
  if (state !== 'linked') must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${c}'`, w.db);
  if (state === 'unlinked') must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${c}'`, w.db);
  return c;
};
let n = 0;
async function acct(w: W, connection: string, o: { rows?: string[]; tracked?: boolean } = {}) {
  const t = `bf${++n}`;
  const custodial = one(w.db, `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${w.e}', 'Bank ${t}', 'Bank Q', 'checking') RETURNING id`);
  // POLY-243 K6/P9: the number sits inside cash's 1101-1199 block, so number order is tree order and 0067 accepts the world
  const account = one(w.db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id, custodial_account_id, nature_class)
    SELECT entity_id, '${1100 + n}', 'Cash ${t}', 'asset', 'debit', 'USD', id, '${custodial}', 'cash' FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'cash' RETURNING id`);
  const pa = one(w.db, `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id) VALUES ('${w.e}', '${connection}', 'pa-${t}', 'Acct ${t}', '${custodial}') RETURNING id`);
  if (o.tracked === false) must(`UPDATE public.provider_account SET tracked = false WHERE id = '${pa}'`, w.db);
  for (const d of o.rows ?? []) rawAt(w, connection, pa, d);
  return { custodial, account, pa, connection };
}
/** A live hand line on `account` (one line; the ledger's own triggers are off in this transaction, as ledger-chain-text plants entries). */
let hand = 9000;
const plantHand = (w: W, account: string, source: 'manual' | 'opening' | 'adjustment' | 'import', date: string, o: { raw?: string } = {}): void => {
  const id = randomUUID();
  const draft = o.raw ? `INSERT INTO public.draft (entity_id, raw_transaction_id, entry_id, actor_kind, actor_id, bumped_xact, bumped_at) VALUES ('${w.e}', '${o.raw}', '${id}', 'user', '${w.owner.id}', pg_current_xact_id(), now());` : '';
  const no = ++hand;
  // The plant writes a 0054 world's rows, which the later rules would refuse. Inside its own transaction it records every journal trigger's mode, switches the user
  // triggers of both tables off, writes, and commits; the next statement puts each back in the mode it had, and the plant proves none is left disabled.
  must(`BEGIN; SET LOCAL session_replication_role = replica; INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${w.owner.id}', NULL, 'session');
    CREATE TABLE IF NOT EXISTS public.qa_plant_triggers (tbl text, trg text, mode "char");
    INSERT INTO public.qa_plant_triggers SELECT tgrelid::regclass::text, tgname, tgenabled FROM pg_trigger WHERE tgrelid IN ('public.journal_entry'::regclass, 'public.journal_line'::regclass) AND NOT tgisinternal;
    ALTER TABLE public.journal_entry DISABLE TRIGGER USER; ALTER TABLE public.journal_line DISABLE TRIGGER USER;
    INSERT INTO public.journal_entry (id, entity_id, journal_number, posting_date, description, actor_kind, actor_id, source_ref, created_txid)
      VALUES ('${id}', '${w.e}', ${no}, DATE '${date}', 'planted ${source}', 'user', '${w.owner.id}', '${source}', pg_current_xact_id());
    INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ('${id}', '${w.e}', 1, '${account}', 'USD', 10, 10);
    ${draft}
    COMMIT;`, w.db);
  must(`DO $r$ DECLARE t record; BEGIN
      FOR t IN SELECT DISTINCT ON (tbl, trg) tbl, trg, mode FROM public.qa_plant_triggers ORDER BY tbl, trg, mode LOOP
        EXECUTE format('ALTER TABLE %s %s TRIGGER %I', t.tbl, CASE t.mode WHEN 'A' THEN 'ENABLE ALWAYS' WHEN 'R' THEN 'ENABLE REPLICA' ELSE 'ENABLE' END, t.trg);
      END LOOP; TRUNCATE public.qa_plant_triggers; END $r$;`, w.db);
  const off = rowsOf(w.db, `SELECT tgname FROM pg_trigger WHERE tgrelid IN ('public.journal_entry'::regclass, 'public.journal_line'::regclass) AND NOT tgisinternal AND tgenabled = 'D'`);
  if (off.length) throw new Error(`the plant left a trigger disabled: ${JSON.stringify(off)}`);
};
const feedRows =(db: string, c: string) => rowsOf(db, `SELECT kind, starts_on::text, ends_on::text FROM public.custodial_feed_current WHERE custodial_account_id = '${c}' ORDER BY starts_on`).map((r) => r.map((v) => (v === '' ? null : v))); // psql prints NULL as ''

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
    const second = one(m.db, `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id) VALUES ('${w.e}', '${linked}', 'pa-second', 'Second', '${s.joined!.custodial}') RETURNING id`);
    rawAt(w, linked, second, '2026-03-15');
    s.unfed = { custodial: one(m.db, `INSERT INTO public.custodial_account (entity_id, name, institution, account_type) VALUES ('${w.e}', 'Plain', 'Bank Q', 'savings') RETURNING id`), pa: '' };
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
  const s: Record<string, { custodial: string; account: string; pa: string; connection: string }> = {};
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
    rawAt(w, s.d!.connection, s.d!.pa, '2026-05-01');
    expect(one(m.db, `SELECT (app.feed_start_at('${w.e}', '${s.d!.custodial}', DATE '2026-05-01') IS NULL)::text`), 'no range covers it: held').toBe('true');
    expect(one(m.db, `SELECT status FROM public.raw_transaction WHERE provider_account_id = '${s.d!.pa}' AND posted_date = DATE '2026-05-01'`), 'and not posted').toBe('unposted');
  });
});

describe('check 3 extended: case (d) plus a live opening refuses (Addendum 2 section 7)', () => {
  it('the migration fails with POLY-220: backfill check 3 failed', async () => {
    const m = at0054();
    const w = await world(m.db);
    const d = await acct(w, seedConn(w, 'linked'), {});
    plantHand(w, d.account, 'opening', '2026-01-05');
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
    plantHand(w, a.account, 'manual', '2026-02-10');
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(3));
  });
  const NO_BACKFILL = (sql: string) => sql.replace('WHERE coalesce(least(x.raw_min, x.imp_min, x.adj_min), x.conn_min) IS NOT NULL', 'WHERE false');
  it('check 1: a live adjustment line on a locked account no range covers', async () => {
    const m = at0054(NO_BACKFILL);
    const w = await world(m.db);
    const a = await acct(w, seedConn(w, 'linked'), {});
    plantHand(w, a.account, 'adjustment', '2026-02-10');
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(1));
  });
  it('check 2: a live import entry consuming a raw row whose date no range covers', async () => {
    const m = at0054(NO_BACKFILL);
    const w = await world(m.db);
    const connection = seedConn(w, 'linked');
    const a = await acct(w, connection, { rows: ['2026-02-10'] });
    const rawId = one(m.db, `SELECT id FROM public.raw_transaction WHERE provider_account_id = '${a.pa}'`);
    plantHand(w, a.account, 'import', '2026-02-10', { raw: rawId });
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(2));
  });
  it('check 4: two current open ranges on one account (the guard switched off for the duplicate insert)', async () => {
    const m = at0054((sql) => sql.replace('DO $mig$\nDECLARE', `SET ROLE poly_owner;--> statement-breakpoint
ALTER TABLE public.custodial_feed_range DISABLE TRIGGER custodial_feed_range_10_guard;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
INSERT INTO public.custodial_feed_range (id, entity_id, custodial_account_id, feed_id, kind, starts_on, ends_on, connection_id, provider_account_id)
  SELECT g.id, f.entity_id, f.custodial_account_id, g.id, 'backfilled', f.starts_on + 1, NULL, f.connection_id, f.provider_account_id
    FROM public.custodial_feed_range f, LATERAL (SELECT gen_random_uuid() AS id) g;--> statement-breakpoint
SET ROLE poly_owner;--> statement-breakpoint
ALTER TABLE public.custodial_feed_range ENABLE ALWAYS TRIGGER custodial_feed_range_10_guard;--> statement-breakpoint
SET ROLE poly_journal;--> statement-breakpoint
DO $mig$\nDECLARE`));
    const w = await world(m.db);
    await acct(w, seedConn(w, 'linked'), { rows: ['2026-02-05'] });
    const r = m.run();
    expect(r.code).not.toBe(0);
    expect(r.err + r.out).toContain(MESSAGE(4));
  });
  it('a clean world passes every check (the positive control for the four above)', async () => {
    const m = at0054();
    const w = await world(m.db);
    await acct(w, seedConn(w, 'linked'), { rows: ['2026-02-05'] });
    const r = m.run();
    expect(r.code, r.err + r.out).toBe(0);
  });
});
