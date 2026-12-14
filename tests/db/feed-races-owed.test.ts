// POLY-220 SC5 / T6, the other two pairs (seceng): an import post against a move later, and an ingest against an ending unmap, each in both orders.
// feed-races.test.ts holds the hand-entry pairs, the guard's own lock and the REPEATABLE READ pair; the two files share the technique (two connections, 500 ms lock_timeout).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { open, type Conn } from './helpers/founder';
import { sessionWithHandle } from './helpers/handle';
import { handPost, one, raw, world, type World } from './helpers/posting';
import { plantRange, T220, unfed, type Fed } from './helpers/feeds';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); }, 120_000);
afterAll(() => disconnect());

const LOCK = '55P03';
const asFresh = async (user: string): Promise<Conn> => open(db, { role: 'poly_app', user, session: sessionWithHandle(db, user, { fresh: true }).id });
const withTimeout = async (c: Conn) => { await c.q(`SET LOCAL lock_timeout = '500ms'`); };
const caught = async (p: Promise<unknown>): Promise<{ code: string; message: string } | null> => p.then(() => null, (x: any) => ({ code: String(x?.code), message: String(x?.message) }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The post is still waiting (not settled) after the pause, so it is queued behind the lock the move holds. */
async function stillWaiting(outcome: Promise<unknown>): Promise<boolean> {
  return (await Promise.race([outcome.then(() => 'settled', () => 'settled'), sleep(600).then(() => 'waiting')])) === 'waiting';
}
const MOVE = 'SELECT app.move_feed_start($1, $2, $3::date, $4)';

describe('an import post against a move later, both orders', () => {
  const feedWithRow = async (start: string, rowDate: string) => {
    const f = await unfed(w);
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start });
    one(db, `UPDATE public.provider_account SET custodial_account_id = '${f.custodial}', tracked = true WHERE id = '${f.pa}' RETURNING 'ok'`); // an import consumes a raw row of a mapped provider account
    const r = raw(w, { providerAccount: f.pa, date: rowDate, amount: '-7.00' });
    return { f, r };
  };
  it('post first: the move waits and is refused 55P03; after the post commits the retry is import_posted', async () => {
    const { f, r } = await feedWithRow('2026-08-01', '2026-08-10');
    const post = await open(db, { role: 'super', user: w.manager.id }); // a superuser transaction with the manager's identity marker holds the posted import open
    const id = (await post.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, DATE '2026-08-10', 'race import', 'import') RETURNING id`, [w.e])).rows[0].id;
    await post.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, 1, $3, 'USD', -7, -7), ($1, $2, 2, $4, 'USD', 7, 7)`, [id, w.e, f.account, w.expenses]);
    await post.q(`INSERT INTO public.draft (entity_id, raw_transaction_id, entry_id, actor_kind, actor_id, bumped_xact, bumped_at) VALUES ($1, $2, $3, 'user', $4, pg_current_xact_id(), now())`, [w.e, r.id, id, w.manager.id]);
    const b = await asFresh(w.owner.id);
    await withTimeout(b);
    const first = await caught(b.q(MOVE, [w.e, f.custodial, '2026-08-15', 'race']));
    expect(first?.code, first?.message).toBe(LOCK);
    await b.end();
    { const x = await post.commit(); expect(x === null ? null : JSON.stringify(x), 'the import commits').toBeNull(); }
    await post.end();
    const c = await asFresh(w.owner.id);
    const retry = await caught(c.q(MOVE, [w.e, f.custodial, '2026-08-15', 'race']));
    expect([retry?.code, retry?.message]).toEqual(T220.IMPORT_POSTED(f.custodial, '2026-08-15'));
    await c.end();
  });
  it('move first: the post waits (blocked on the lock) and is refused at commit as a held row; the move stands', async () => {
    const { f, r } = await feedWithRow('2026-09-01', '2026-09-10');
    const m = await asFresh(w.owner.id);
    await m.q(MOVE, [w.e, f.custodial, '2026-09-15', 'race']); // the row on 09-10 is unposted: the move may uncover it
    const posting = handPost(w, w.manager, [r], [{ account: f.account, amount: '-7.00' }, { account: w.expenses, amount: '7.00' }], { sourceRef: 'import' });
    const outcome = posting.then(() => null as null | { code: string; message: string }, (x: any) => ({ code: String(x?.code ?? x?.cause?.code), message: String(x?.message ?? x?.cause?.message) }));
    expect(await stillWaiting(outcome), 'the post waits behind the move\'s lock').toBe(true);
    expect(await m.commit(), 'the move commits').toBeNull();
    await m.end();
    const refused = await outcome;
    expect(refused, 'the post is refused once the move has uncovered its day').not.toBeNull();
    expect(JSON.stringify([refused?.code, refused?.message])).toEqual(JSON.stringify(T220.IMPORT_HELD(r.id)));
    expect(one(db, `SELECT count(*) FROM public.draft WHERE raw_transaction_id = '${r.id}' AND entry_id IS NOT NULL`), 'no entry was posted').toBe('0');
    expect(one(db, `SELECT starts_on::text FROM public.custodial_feed_current WHERE custodial_account_id = '${f.custodial}'`)).toBe('2026-09-15');
  });
});

describe('an ingest against an ending unmap, both orders', () => {
  const UNMAP = 'SELECT app.map_provider_account($1, $2, NULL::uuid, NULL::date)';
  const insertRaw = (c: Conn, f: Fed, date: string) => c.q(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, dedup_hash)
    VALUES ($1, $2, $3, $4, $5::date, -3.0000, 'USD', 'Ingest race', '', sha256(convert_to($6, 'UTF8')))`, [w.e, w.connection, w.batch, f.pa, date, `${f.pa}|${date}|${Math.random()}`]);
  const mappedFeed = async (start: string) => {
    const f = await unfed(w);
    plantRange(db, w, { custodial: f.custodial, kind: 'started', start });
    one(db, `UPDATE public.provider_account SET custodial_account_id = '${f.custodial}', tracked = true WHERE id = '${f.pa}' RETURNING 'ok'`);
    raw(w, { providerAccount: f.pa, date: start, amount: '-1.00' });
    return f;
  };
  const endOf = (f: Fed) => one(db, `SELECT coalesce(ends_on::text, 'open') FROM public.custodial_feed_current WHERE custodial_account_id = '${f.custodial}' ORDER BY starts_on DESC LIMIT 1`);
  const heldOn = (f: Fed, day: string) => one(db, `SELECT (app.feed_start_at('${w.e}', '${f.custodial}', DATE '${day}') IS NULL)::text`) === 'true';

  it('ingest first: whichever way the unmap is ordered, the end counts the ingested row, or the row is held', async () => {
    const f = await mappedFeed('2026-10-01');
    const ing = await open(db, { role: 'super' });
    await insertRaw(ing, f, '2026-10-09');
    const u = await asFresh(w.owner.id);
    await withTimeout(u);
    const first = await caught(u.q(UNMAP, [w.e, f.pa]));
    if (first === null) expect(await u.commit()).toBeNull();
    else expect(first.code, first.message).toBe(LOCK); // an ingest that bumps the write sequence puts the unmap behind it
    await u.end();
    expect(await ing.commit()).toBeNull();
    await ing.end();
    if (first !== null) {
      const again = await asFresh(w.owner.id);
      await again.q(UNMAP, [w.e, f.pa]);
      expect(await again.commit()).toBeNull();
      await again.end();
      expect(endOf(f), 'E counts the ingested row: the day after 2026-10-09').toBe('2026-10-10');
    } else {
      expect(endOf(f) > '2026-10-09' || heldOn(f, '2026-10-09'), `E ${endOf(f)} counts the row, or the row is held`).toBe(true);
    }
  });
  it('unmap first: a row ingested after it, on or after E, is held and never covered by the ended range', async () => {
    const f = await mappedFeed('2026-11-01');
    const u = await asFresh(w.owner.id);
    await u.q(UNMAP, [w.e, f.pa]); // E = 2026-11-02, computed from the one row
    const ing = await open(db, { role: 'super' });
    await ing.q(`SET LOCAL lock_timeout = '500ms'`);
    const waited = await caught(insertRaw(ing, f, '2026-11-09'));
    await ing.end();
    expect(waited === null || waited.code === LOCK, JSON.stringify(waited)).toBe(true);
    expect(await u.commit()).toBeNull();
    await u.end();
    const late = await open(db, { role: 'super' });
    await insertRaw(late, f, '2026-11-09');
    expect(await late.commit()).toBeNull();
    await late.end();
    expect(endOf(f)).toBe('2026-11-02');
    expect(heldOn(f, '2026-11-09'), 'the late row is held').toBe(true);
  });
});
