// Bulk bank rows for plan and timing tests (POLY-225 SC6, POLY-238): n copies of one product-posted template row in the template's entity,
// dated across ten years, written as superuser with user triggers off (no chain: no plan reads it). Posted copies carry their entry, lines and
// draft; unposted copies are the bank row alone. Each call is its own transaction per chunk; ANALYZE is the caller's.
import { must } from './sql';

const CHUNK = 10_000; // the sql helper answers each call within 60 s

export type BulkOpts = { posted: boolean; seed: number; actor: string; words: readonly string[] };

/** n copies of `tmplRaw` in its entity. `words` is the payee vocabulary, picked by a seeded stride. */
export function bulkRows(db: string, tmplRaw: string, n: number, o: BulkOpts): void {
  for (let from = 1; from <= n; from += CHUNK) bulkChunk(db, tmplRaw, from, Math.min(n, from + CHUNK - 1), o);
}

function bulkChunk(db: string, tmplRaw: string, from: number, to: number, { posted, seed, actor, words: vocab }: BulkOpts): void {
  const words = `ARRAY[${vocab.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ')}]::text[]`;
  const cols = (t: string) => `(SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) FROM pg_attribute WHERE attrelid = '${t}'::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '')`;
  must(`BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO app.tx_identity (xid, user_id, session_id, kind) VALUES (pg_current_xact_id(), '${actor}', NULL, 'session'); -- the ENABLE ALWAYS triggers want an acting user (helpers/job.ts)
-- Fixture load only: the per-row ENABLE ALWAYS triggers take over 10 ms a row (4,500 rows ran past 60 s), so the file's own database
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

/** The four tables a page read must never scan whole (POLY-225 SC6, POLY-238). */
export const WATCHED = ['raw_transaction', 'draft', 'journal_entry', 'journal_line'] as const;
export const ANALYZE_ALL = 'ANALYZE public.raw_transaction; ANALYZE public.journal_entry; ANALYZE public.journal_line; ANALYZE public.draft; ANALYZE public.ledger_account;';
