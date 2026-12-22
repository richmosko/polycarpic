// POLY-253d (seams § 3): the first import after a feed is mapped reads from the feed start, capped at the provider's declared depth; later runs read the poll's 30
// days. The map goes through the product route (app.map_provider_account sets provider_account.first_import_from); the import is the real `ingest` under the real
// withSystem marker, on persona 1 (declares 730 days). A failed run leaves the first import pending. Small data: one account per case. Titles end [red if: <mutation>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Opener } from '@poly/secrets';
import { close, configure } from '../../packages/db/src/startup.ts';
import { cloneMigrated, dbEnv } from './helpers/api';
import { mapRoute, nextManager } from './helpers/feeds';
import { seedGrant } from './helpers/job';
import { custodialOf, one, providerAccountOf, world, type World } from './helpers/posting';
import { must } from './helpers/sql';
import { startTestParser, type TestParser } from './helpers/parser';
import { gateFile, socketRefusal } from './helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only

const DAY = 86_400_000;
const today = new Date().toISOString().slice(0, 10);
const ago = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);
const WINDOW = { from: ago(30), to: today }; // import-poll.ts lastDays(now, 30)
const NEVER_OPEN = { use: async () => { throw new Error('the persona source opens nothing'); } } as unknown as Opener;

let db: string;
let w: World;
let dbm: typeof import('../../packages/db/src/index.ts');
let ingest: (tx: any, opener: Opener, transport: unknown, target: { entityId: string; connectionId: string }, range: { from: string; to: string }) => Promise<{ batchId: string }>;
let P: TestParser;

beforeAll(async () => { if (gate.skip) return;
  db = cloneMigrated();
  configure({ app: dbEnv('poly_app', db), worker: dbEnv('poly_worker', db), max: 4 });
  dbm = await import('../../packages/db/src/index.ts');
  ({ ingest } = (await import('../../packages/import/src/ingest.ts')) as any);
  w = await world(db);
  P = await startTestParser();
}, 120_000);
afterAll(async () => { if (gate.skip) return; await P?.close(); await close(); });

/** A persona 1 connection with one tracked provider account (`ref`), mapped through the route to a new checking account at `feedStart`. */
async function mappedPersona(ref: 'p1-chk' | 'p1-sav', feedStart: string) {
  const connection = one(db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${w.e}', 'fake-persona-1', 'aggregator', '${w.owner.id}') RETURNING id`);
  const grant = seedGrant(db, w.e, connection);
  const pa = providerAccountOf(db, w.e, connection, null, ref);
  const c = await custodialOf(db, w.e, w.owner.handle, 'checking', `Bank ${ref} ${feedStart}`);
  const r = await mapRoute(w, nextManager(w).handle, pa, { custodialAccountId: c.custodial, feedStart });
  expect(r.status, r.text).toBe(200);
  const target = { entityId: w.e, connectionId: connection };
  const run = () => dbm.withSystem('import_poll', target, new Uint8Array(grant), (tx: any) => ingest(tx, NEVER_OPEN, P.transport, target, WINDOW));
  const pending = () => one(db, `SELECT COALESCE(first_import_from::text, '') FROM public.provider_account WHERE id = '${pa}'`) || null;
  const oldest = () => one(db, `SELECT COALESCE(min(posted_date)::text, '') FROM public.raw_transaction WHERE provider_account_id = '${pa}'`) || null;
  const before = (day: string) => Number(one(db, `SELECT count(*) FROM public.raw_transaction WHERE provider_account_id = '${pa}' AND posted_date < '${day}'`));
  const batchFrom = (id: string) => one(db, `SELECT range_from::text FROM public.import_batch WHERE id = '${id}'`);
  return { pa, run, pending, oldest, before, batchFrom };
}

describe.skipIf(gate.skip)('the first import of a newly mapped feed', () => {
  it('the map sets first_import_from to the feed start  [red if: the map leaves it unset, so the first import reads 30 days]', async () => {
    const m = await mappedPersona('p1-chk', ago(200));
    expect(m.pending()).toBe(ago(200));
  }, 60_000);

  it('reads from a feed start older than 30 days, brings in the older rows, records the range and clears the pending mark; the next run reads 30 days  [red if: import_poll reads 30 days whatever the feed start says (the POLY-253 fault)]', async () => {
    const m = await mappedPersona('p1-chk', ago(120));
    const first = await m.run();
    expect(m.before(WINDOW.from), 'rows older than the 30-day window arrived').toBeGreaterThan(0);
    expect(m.oldest()! >= ago(120), 'nothing before the feed start').toBe(true);
    expect(m.batchFrom(first.batchId)).toBe(ago(120));
    expect(m.pending(), 'the first import ended: nothing pending').toBeNull();
    const second = await m.run();
    expect(m.batchFrom(second.batchId), 'a later run keeps the 30-day window').toBe(WINDOW.from);
  }, 120_000);

  it('a feed start older than the declared depth reads from today less 730 days  [red if: the depth cap is missing]', async () => {
    const m = await mappedPersona('p1-sav', ago(900));
    const first = await m.run();
    expect(m.batchFrom(first.batchId)).toBe(ago(730));
    expect(m.oldest()! >= ago(730), 'nothing older than the depth').toBe(true);
    expect(m.before(ago(700)), 'rows near the depth arrived').toBeGreaterThan(0);
  }, 120_000);

  it('a failed first run leaves first_import_from set, so the next run reads from the feed start again  [red if: the mark is cleared before the batch ends]', async () => {
    const m = await mappedPersona('p1-chk', ago(90));
    // A planted failure inside the run: the database refuses this account's rows (superuser, removed in `finally`).
    must(`CREATE FUNCTION public.qa253_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.provider_account_id = '${m.pa}' THEN RAISE EXCEPTION 'qa253 planted'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER qa253_refuse BEFORE INSERT ON public.raw_transaction FOR EACH ROW EXECUTE FUNCTION public.qa253_refuse();`, db);
    try {
      await expect(m.run()).rejects.toSatisfy((e: any) => String(e?.cause?.message ?? e?.message).includes('qa253 planted'));
    } finally {
      must('DROP TRIGGER qa253_refuse ON public.raw_transaction; DROP FUNCTION public.qa253_refuse();', db);
    }
    expect(m.pending()).toBe(ago(90));
    const again = await m.run();
    expect(m.batchFrom(again.batchId)).toBe(ago(90));
    expect(m.pending()).toBeNull();
  }, 120_000);
});
