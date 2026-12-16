// POLY-225 SC6 (security.md @ 8a1782172) and ruling.md §6 @ c5a0a87f5: what response time tells a caller about other people's books.
// Data: a one-seat caller with 4,500 posted bank rows (Persona 1's ten-year count is 4,532; payees from Persona 1's own vocabulary) and 450
// waiting, beside 200,000 foreign posted bank rows and 20,000 foreign waiting rows interleaved by date, each posted row with its entry, two
// lines and its draft. Bulk rows are copies of one product-posted template row per entity, written as superuser in replica mode (no chain:
// the plan shape does not read it), then ANALYZE. Expected (plan shape, not wall time, so a slow runner cannot flake it): for every
// statement the composer sends after the entity list, EXPLAIN (ANALYZE, FORMAT JSON) as poly_app shows no Seq Scan on raw_transaction,
// journal_entry or journal_line, and the rows read from each stay under 3x the caller's own rows there. And the ruling's Persona 1 guard:
// 5 warm searches through the route, each under 1,000 ms (expected ~3 ms, unmeasured). Serial, ops area. Titles end [red if: <wrong build>].
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generatePersonaRows, persona1 } from '../../packages/import/src/personas/index.ts';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld } from './helpers/feeds';
import { must } from './helpers/sql';
import { count, draftOf, one, type World } from './helpers/posting';
import { composerStatements, matchStatements, planAs, postedBank, scansOf, searchRoute, waiting, type Input } from './helpers/search';

const OWN = 4_500;
const OWN_WAITING = 450;
const FOREIGN = 200_000;
const FOREIGN_WAITING = 20_000;
const LIMIT_MS = 1_000;
const RUNS = 5;
const WATCHED = ['raw_transaction', 'journal_entry', 'journal_line'];

let db: string;
let me: World;
let them: World;
let vocab: string[];
const own: Record<string, number> = {};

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

beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  const today = new Date().toISOString().slice(0, 10);
  vocab = [...new Set(['p1-chk', 'p1-card'].flatMap((ref) => generatePersonaRows(persona1, ref, { from: '2020-01-01', to: today }).map((r) => r.payee)))].filter((p) => /[\p{L}\p{N}]{2}/u.test(p)).slice(0, 400);
  expect(vocab.length, 'Persona 1 payees (9 distinct on both accounts)').toBeGreaterThanOrEqual(5);
  me = await fedWorld(db);
  them = await fedWorld(db);
  const mine = await postedBank(me, vocab[0]!);
  const theirs = await postedBank(them, vocab[0]!);
  expect(draftOf(db, mine.raw.id)!.entryId).toBe(mine.entryId);
  bulk(mine.raw.id, OWN - 1, true, 1, me.manager.id);
  bulk(waiting(me, vocab[1]!).id, OWN_WAITING - 1, false, 2, me.manager.id);
  bulk(theirs.raw.id, FOREIGN - 1, true, 3, them.manager.id);
  bulk(waiting(them, vocab[1]!).id, FOREIGN_WAITING - 1, false, 4, them.manager.id);
  must('ANALYZE public.raw_transaction; ANALYZE public.journal_entry; ANALYZE public.journal_line; ANALYZE public.draft; ANALYZE public.ledger_account;', db);
  for (const t of WATCHED) own[t] = count(db, `SELECT count(*) FROM public.${t} WHERE entity_id = '${me.e}'`);
  expect(own.raw_transaction, 'the fixture: the caller\'s bank rows').toBe(OWN + OWN_WAITING);
  expect(count(db, `SELECT count(*) FROM public.raw_transaction WHERE entity_id = '${them.e}'`), 'the fixture: foreign bank rows').toBe(FOREIGN + FOREIGN_WAITING);
}, 600_000);
afterAll(async () => { await disconnect(); });

const broad = (payee: string): string => payee.replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 2).toLowerCase();
const CASES = (): [string, Input][] => [
  ['a broad prefix, all groups', { q: broad(vocab[0]!) }],
  ['a whole payee word, all groups', { q: vocab[0]!.split(/[^\p{L}\p{N}]+/u).find(Boolean)! }],
  ['posted alone', { q: broad(vocab[0]!), group: 'posted' }],
  ['not posted alone', { q: broad(vocab[1]!), group: 'unposted' }],
  ['accounts alone', { q: 'ch', group: 'accounts' }],
  ['a Journal ID', { q: `je-${one(db, `SELECT max(journal_number)::text FROM public.journal_entry WHERE entity_id = '${me.e}'`)}` }],
];

describe('SC6: plan shape with 200,000 foreign bank rows', () => {
  it.each([0, 1, 2, 3, 4, 5])('case %i: no Seq Scan on raw_transaction, journal_entry or journal_line; rows read under 3x the caller\'s own  [red if: the bound array is dropped (policy only)]', async (i) => {
    const [label, input] = CASES()[i]!;
    const { sent } = await composerStatements(me.manager, input);
    const statements = matchStatements(sent);
    expect(statements.length, `${label}: the composer ran its statements`).toBeGreaterThan(0);
    for (const s of statements) {
      const scans = scansOf(await planAs(me.manager, s)).filter((x) => WATCHED.includes(x.relation));
      for (const x of scans) expect(x.type, `${label}: ${x.relation} in ${s.text.slice(0, 120)}`).not.toBe('Seq Scan');
      // SC6 "rows read stay under 3x the caller's own", read per scan node (seceng-225 asked): a statement may pass over its own rows more
      // than once, and a dropped array shows as one node reading the foreign 200,000.
      for (const x of scans) {
        expect(x.read, `${label}: rows read by one ${x.type} on ${x.relation} (own ${own[x.relation]})`).toBeLessThan(3 * own[x.relation]!);
      }
    }
  }, 120_000);
});

describe('the ruling\'s Persona 1 guard (§6): 5 warm searches, each under 1,000 ms', () => {
  it('through the route, one warm-up then five timed  [red if: a search takes a second]', async () => {
    const q = broad(vocab[0]!);
    expect((await searchRoute(me.manager, { q })).status).toBe(200);
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now();
      const a = await searchRoute(me.manager, { q });
      times.push(performance.now() - t0);
      expect(a.status, a.text).toBe(200);
    }
    process.stdout.write(`[POLY-225 SC6] own=${OWN} foreign=${FOREIGN} runs=${times.map((t) => t.toFixed(1)).join(',')}ms limit=${LIMIT_MS}ms\n`);
    for (const t of times) expect(t).toBeLessThan(LIMIT_MS);
  }, 60_000);
});
