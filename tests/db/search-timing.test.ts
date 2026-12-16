// POLY-225 SC6 (security.md; ruling.md §3 and §6 @ c5a0a87f5, Addendum 1 @ aaedb2cef): what a search's
// time tells a caller about other people's books. The ruled shape: every searched read carries the bound entity array, and the search
// transaction alone runs with enable_seqscan and jit off. Expected, read from the plan and never from wall time (a slow runner cannot flake
// it), for every searched statement (posted, not posted yet, accounts and the Journal ID) planned in the composer's own transaction:
//   - no Seq Scan on raw_transaction, draft, journal_entry or journal_line;
//   - every row a scan node reads (returned, or removed by a filter or recheck) is the caller's: no node reads, in one loop, more rows of
//     a table than the caller holds there, while the foreign rows are at least as many;
// (The next query on the same pooled connection having the defaults back is search-cost.test.ts's, as Addendum 1 item 3 places it.)
// Three fixtures, each its own database, the foreign rows split over three entities, and the caller also seated (viewer) in a
// purge-pending entity with as many rows as its own, which the policy shows and the bound array leaves out: a small share (own 300 of 3,300 posted), a half share (own 4,500 of 9,000, Persona 1's ten-year
// size, which also runs the ruling's guard: 5 warm searches each under 1,000 ms), and a small instance (own 20 of 40). Bulk rows are
// copies of one product-posted template row per entity, written as superuser with user triggers off (no chain: no plan reads it), then
// ANALYZE. Red with the settings removed, and red with one array dropped. Serial, ops area. Titles end [red if: <wrong build>].
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withSession } from '../../packages/db/src/index.ts';
import { clientOf } from '../../packages/db/src/auth.ts';
import { generatePersonaRows, persona1 } from '../../packages/import/src/personas/index.ts';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { must } from './helpers/sql';
import { count, draftOf, one, type World } from './helpers/posting';
import { composerPlans, postedBank, scansOf, searchRoute, seat, waiting, type Input } from './helpers/search';

const LIMIT_MS = 1_000;
const RUNS = 5;
const WATCHED = ['raw_transaction', 'draft', 'journal_entry', 'journal_line'];
const FOREIGN_ENTITIES = 3;

let db: string;
let vocab: string[];

/** n copies of `tmplRaw` (posted: with its entry, lines and draft; unposted: the row alone) in the template's entity, dated across ten years. */
const CHUNK = 10_000; // the sql helper answers each call within 60 s
function bulk(tmplRaw: string, n: number, posted: boolean, seed: number, actor: string): void {
  for (let from = 1; from <= n; from += CHUNK) bulkChunk(tmplRaw, from, Math.min(n, from + CHUNK - 1), posted, seed, actor);
}
function bulkChunk(tmplRaw: string, from: number, to: number, posted: boolean, seed: number, actor: string): void {
  const words = `ARRAY[${vocab.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ')}]::text[]`;
  const cols = (t: string) => `(SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) FROM pg_attribute WHERE attrelid = '${t}'::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '')`;
  must(`BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${actor}', NULL, 'session'); -- the ENABLE ALWAYS triggers want an acting user (helpers/job.ts)
-- Fixture load only: the per-row ENABLE ALWAYS triggers take over 10 ms a row (4,500 rows ran past 60 s), so this file's own database
-- loads with user triggers off and puts each trigger back in its own mode before COMMIT. Foreign keys stay on (internal triggers).
CREATE TEMP TABLE trig_mode ON COMMIT DROP AS
  SELECT tgrelid::regclass::text AS rel, tgname, tgenabled FROM pg_trigger
   WHERE NOT tgisinternal AND tgrelid IN ('public.raw_transaction'::regclass, 'public.journal_entry'::regclass, 'public.journal_line'::regclass, 'public.draft'::regclass);
ALTER TABLE public.raw_transaction DISABLE TRIGGER USER;
ALTER TABLE public.journal_entry DISABLE TRIGGER USER;
ALTER TABLE public.journal_line DISABLE TRIGGER USER;
ALTER TABLE public.draft DISABLE TRIGGER USER;
CREATE TEMP TABLE g ON COMMIT DROP AS
  SELECT i, gen_random_uuid() AS raw_id, gen_random_uuid() AS entry_id, gen_random_uuid() AS draft_id,
         (DATE '2016-09-12' + ((i * 7 + ${seed}) % 3650))::date AS d,
         (${words})[1 + ((i * 7919 + ${seed}) % ${vocab.length})] AS payee,
         (SELECT coalesce(max(journal_number), 0) FROM public.journal_entry WHERE entity_id = (SELECT entity_id FROM public.raw_transaction WHERE id = '${tmplRaw}')) + (i - ${from} + 1) AS jn
  FROM generate_series(${from}, ${to}) i;
DO $do$
DECLARE c text; tmpl_entry uuid; tmpl_draft uuid;
BEGIN
  SELECT d.entry_id, d.id INTO tmpl_entry, tmpl_draft FROM public.draft d WHERE d.raw_transaction_id = '${tmplRaw}';
  c := ${cols('public.raw_transaction')};
  EXECUTE format('INSERT INTO public.raw_transaction (%1$s) SELECT %1$s FROM (SELECT (jsonb_populate_record(NULL::public.raw_transaction, to_jsonb(t) - ''payee_search'' || jsonb_build_object(''id'', g.raw_id, ''posted_date'', g.d, ''payee'', g.payee, ''provider_txn_id'', g.raw_id::text, ''dedup_hash'', chr(92) || ''x'' || encode(sha256(convert_to(g.raw_id::text, ''UTF8'')), ''hex'')))).* FROM public.raw_transaction t CROSS JOIN g WHERE t.id = %2$L) x', c, '${tmplRaw}');
  IF ${posted ? 'true' : 'false'} THEN
    c := ${cols('public.journal_entry')};
    EXECUTE format('INSERT INTO public.journal_entry (%1$s) SELECT %1$s FROM (SELECT (jsonb_populate_record(NULL::public.journal_entry, to_jsonb(t) - ''description_search'' || jsonb_build_object(''id'', g.entry_id, ''journal_number'', g.jn, ''posting_date'', g.d, ''description'', g.payee))).* FROM public.journal_entry t CROSS JOIN g WHERE t.id = %2$L) x', c, tmpl_entry);
    c := ${cols('public.journal_line')};
    EXECUTE format('INSERT INTO public.journal_line (%1$s) SELECT %1$s FROM (SELECT (jsonb_populate_record(NULL::public.journal_line, to_jsonb(t) - ''memo_search'' || jsonb_build_object(''id'', gen_random_uuid(), ''entry_id'', g.entry_id))).* FROM public.journal_line t CROSS JOIN g WHERE t.entry_id = %2$L) x', c, tmpl_entry);
    c := ${cols('public.draft')};
    EXECUTE format('INSERT INTO public.draft (%1$s) SELECT %1$s FROM (SELECT (jsonb_populate_record(NULL::public.draft, to_jsonb(t) || jsonb_build_object(''id'', g.draft_id, ''raw_transaction_id'', g.raw_id, ''entry_id'', g.entry_id))).* FROM public.draft t CROSS JOIN g WHERE t.id = %2$L) x', c, tmpl_draft);
  END IF;
END
$do$;
DO $restore$
DECLARE t record;
BEGIN
  FOR t IN SELECT * FROM trig_mode LOOP
    EXECUTE format('ALTER TABLE %s %s TRIGGER %I', t.rel,
      CASE t.tgenabled WHEN 'A' THEN 'ENABLE ALWAYS' WHEN 'R' THEN 'ENABLE REPLICA' WHEN 'D' THEN 'DISABLE' ELSE 'ENABLE' END, t.tgname);
  END LOOP;
END
$restore$;
DELETE FROM app.tx_identity WHERE xid = pg_current_xact_id();
COMMIT;`, db);
}

const broad = (payee: string): string => payee.replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 2).toLowerCase();

type Fixture = { label: string; own: number; ownWaiting: number; foreign: number; foreignWaiting: number; guard: boolean };
const FIXTURES: Fixture[] = [
  { label: 'a small share', own: 300, ownWaiting: 30, foreign: 3_000, foreignWaiting: 300, guard: false },
  { label: 'a half share (Persona 1 ten years)', own: 4_500, ownWaiting: 450, foreign: 4_500, foreignWaiting: 450, guard: true },
  { label: 'a small instance', own: 20, ownWaiting: 5, foreign: 20, foreignWaiting: 5, guard: false },
];

for (const fx of FIXTURES) {
  describe(`SC6 with ${fx.label}: own ${fx.own} posted and ${fx.ownWaiting} waiting, foreign ${fx.foreign} and ${fx.foreignWaiting}`, () => {
    let me: World;
    const themIds: string[] = [];
    const own: Record<string, number> = {};
    beforeAll(async () => {
      db = cloneMigrated();
      connect(db);
      const today = new Date().toISOString().slice(0, 10);
      vocab ??= [...new Set(['p1-chk', 'p1-card'].flatMap((ref) => generatePersonaRows(persona1, ref, { from: '2020-01-01', to: today }).map((r) => r.payee)))].filter((p) => /[\p{L}\p{N}]{2}/u.test(p)).slice(0, 400);
      expect(vocab.length, 'Persona 1 payees (9 distinct on both accounts)').toBeGreaterThanOrEqual(5);
      me = await fedWorld(db);
      const mine = await postedBank(me, vocab[0]!);
      expect(draftOf(db, mine.raw.id)!.entryId).toBe(mine.entryId);
      bulk(mine.raw.id, fx.own - 1, true, 1, me.manager.id);
      bulk(waiting(me, vocab[1]!).id, fx.ownWaiting - 1, false, 2, me.manager.id);
      // A seat in an entity whose purge is pending: the policy (visible_entities) still shows it, the composer's array leaves it out
      // (purged_at IS NULL). Without this a one-seat caller's array equals the policy's set, and a dropped array changes no row read.
      const gone = await fedWorld(db);
      bulk((await postedBank(gone, vocab[0]!)).raw.id, fx.own - 1, true, 9, gone.manager.id);
      bulk(waiting(gone, vocab[1]!).id, fx.ownWaiting - 1, false, 10, gone.manager.id);
      seat(gone, me.manager, 'viewer');
      must(`UPDATE public.entity SET purged_at = now(), founding_owner_user_id = NULL, name = NULL, type_id = NULL, tax_classification = NULL WHERE id = '${gone.e}'`, db);
      expect(one(db, `SELECT purged_at IS NOT NULL FROM public.entity WHERE id = '${gone.e}'`), 'the fixture: the purge-pending entity').toBe('t');
      themIds.push(gone.e);
      // seceng-225: the device holds only while the policy still shows the tombstone's rows; if it ever stops, the dropped-array faults
      // would pass quietly, so read them as the caller under the policy alone (no array).
      const underPolicy = await withSession(me.manager.handle, async (tx) => {
        const r = await clientOf(tx as never).query(`SELECT (SELECT count(*) FROM public.journal_entry WHERE entity_id = $1)::int AS je, (SELECT count(*) FROM public.draft WHERE entity_id = $1)::int AS d, (SELECT count(*) FROM public.raw_transaction WHERE entity_id = $1)::int AS r`, [gone.e]);
        return r.rows[0] as { je: number; d: number; r: number };
      });
      expect(underPolicy, 'the caller reads the purged entity\'s rows under the policy alone').toEqual({ je: fx.own, d: fx.own, r: fx.own + fx.ownWaiting });
      // the foreign rows in several entities (Addendum 1 item 3), each entity's share a third
      for (let k = 0; k < FOREIGN_ENTITIES; k++) {
        const them = await fedWorld(db);
        themIds.push(them.e);
        const posted = Math.ceil(fx.foreign / FOREIGN_ENTITIES);
        const waits = Math.ceil(fx.foreignWaiting / FOREIGN_ENTITIES);
        bulk((await postedBank(them, vocab[0]!)).raw.id, posted - 1, true, 3 + 2 * k, them.manager.id);
        bulk(waiting(them, vocab[1]!).id, waits - 1, false, 4 + 2 * k, them.manager.id);
      }
      must('ANALYZE public.raw_transaction; ANALYZE public.journal_entry; ANALYZE public.journal_line; ANALYZE public.draft; ANALYZE public.ledger_account;', db);
      for (const t of WATCHED) own[t] = count(db, `SELECT count(*) FROM public.${t} WHERE entity_id = '${me.e}'`);
      for (const t of WATCHED) {
        const foreign = count(db, `SELECT count(*) FROM public.${t} WHERE entity_id = ANY('{${themIds.join(',')}}'::uuid[])`);
        expect(foreign, `the fixture: foreign ${t} rows at least the caller's`).toBeGreaterThanOrEqual(own[t]!);
      }
      expect(own.raw_transaction, 'the fixture: the caller\'s bank rows').toBe(fx.own + fx.ownWaiting);
    }, 300_000);
    afterAll(async () => { await disconnect(); });

    const cases = (): [string, Input][] => [
      ['a broad prefix, all groups', { q: broad(vocab[0]!) }],
      ['a whole payee word, all groups', { q: vocab[0]!.split(/[^\p{L}\p{N}]+/u).find(Boolean)! }],
      ['posted alone', { q: broad(vocab[0]!), group: 'posted' }],
      ['not posted alone', { q: broad(vocab[1]!), group: 'unposted' }],
      ['accounts alone', { q: 'ch', group: 'accounts' }],
      ['a Journal ID', { q: `je-${one(db, `SELECT max(journal_number)::text FROM public.journal_entry WHERE entity_id = '${me.e}'`)}` }],
    ];
    it.each([0, 1, 2, 3, 4, 5])('case %i: no Seq Scan on raw_transaction, draft, journal_entry or journal_line; no node reads a row that is not the caller\'s  [red if: the settings are removed, or one array is dropped]', async (i) => {
      const [label, input] = cases()[i]!;
      const { plans } = await composerPlans(me.manager, input);
      expect(plans.length, `${label}: the composer ran its searched statements`).toBeGreaterThan(0);
      for (const { text, plan } of plans) {
        const where = `${label}: ${text.replace(/\s+/g, ' ').slice(0, 110)}`;
        for (const x of scansOf(plan).filter((n) => WATCHED.includes(n.relation))) {
          expect(x.type, `${where}: ${x.relation}`).not.toBe('Seq Scan');
          // per loop: an inner scan run once per outer row reads the caller's rows again, not another entity's
          expect(x.perLoop, `${where}: rows one ${x.type} read in one loop from ${x.relation} (the caller holds ${own[x.relation]})`).toBeLessThanOrEqual(own[x.relation]!);
        }
      }
    }, 120_000);

    if (fx.guard) {
      it('the ruling\'s Persona 1 guard (§6): one warm-up, then 5 searches through the route each under 1,000 ms  [red if: a search takes a second]', async () => {
        const q = broad(vocab[0]!);
        expect((await searchRoute(me.manager, { q })).status).toBe(200);
        const times: number[] = [];
        for (let i = 0; i < RUNS; i++) {
          const t0 = performance.now();
          const a = await searchRoute(me.manager, { q });
          times.push(performance.now() - t0);
          expect(a.status, a.text).toBe(200);
        }
        process.stdout.write(`[POLY-225 SC6] own=${fx.own} foreign=${fx.foreign} runs=${times.map((t) => t.toFixed(1)).join(',')}ms limit=${LIMIT_MS}ms\n`);
        for (const t of times) expect(t).toBeLessThan(LIMIT_MS);
      }, 60_000);
    }
  });
}
