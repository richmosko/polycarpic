-- POLY-109 (architect-ruling.md §2, §4; seceng H2, H3, H7): the catalog facts of the hash chain. Behaviour is in tests/db/ledger-chain*.test.ts.
BEGIN;
SELECT no_plan();

SELECT columns_are('public', 'journal_chain', ARRAY['entity_id', 'journal_number', 'entry_id', 'prev_hash', 'entry_hash', 'alg_version']);
SELECT is((SELECT count(*)::int FROM pg_attribute a WHERE a.attrelid = 'public.journal_chain'::regclass AND a.attnum > 0 AND NOT a.attisdropped
  AND (NOT a.attnotnull OR a.atthasdef OR a.attidentity <> '' OR a.attgenerated <> '')), 0,
  'journal_chain: every column NOT NULL, none with a default, an identity or a generation (a writer states every value)');
-- addendum 6(a): keyed by the entry (C-18), one link per number per entity
SELECT col_is_pk('public', 'journal_chain', ARRAY['entry_id']);
SELECT col_is_unique('public', 'journal_chain', ARRAY['entity_id', 'journal_number']);
SELECT ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.journal_chain'::regclass), 'journal_chain: row security enabled and forced');
SELECT is((SELECT pg_get_userbyid(relowner)::text FROM pg_class WHERE oid = 'public.journal_chain'::regclass), 'poly_owner', 'journal_chain is poly_owner''s');
SELECT columns_are('public', 'entity_journal_counter', ARRAY['entity_id', 'last_number', 'head_number', 'head_hash']);
SELECT col_not_null('public', 'entity_journal_counter', 'head_number', 'head_number is NOT NULL');
SELECT col_not_null('public', 'entity_journal_counter', 'head_hash', 'head_hash is NOT NULL after the backfill');

-- the five new triggers, all ENABLE ALWAYS; the chain fires deferred and after the other deferred checks (name order)
SELECT is((SELECT array_agg(c.relname || '.' || t.tgname || ':' || t.tgenabled::text ORDER BY 1) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
  WHERE NOT t.tgisinternal AND (c.relname = 'journal_chain' OR t.tgname IN ('journal_entry_50_chain', 'journal_line_15_chain_guard'))),
  ARRAY['journal_chain.journal_chain_05_refuse:A', 'journal_chain.journal_chain_90_append_only:A', 'journal_chain.journal_chain_91_no_truncate:A',
    'journal_entry.journal_entry_50_chain:A', 'journal_line.journal_line_15_chain_guard:A',
    'journal_chain.journal_chain_95_write_seq_ins:A', 'journal_chain.journal_chain_95_write_seq_upd:A', 'journal_chain.journal_chain_95_write_seq_del:A', 'journal_chain.journal_chain_10_version:A'], 'the five triggers of this loop, the three write-sequence triggers (POLY-110 J4) and the version guard (POLY-223 §2.5), ENABLE ALWAYS');
SELECT ok((SELECT tgdeferrable AND tginitdeferred FROM pg_trigger WHERE tgrelid = 'public.journal_entry'::regclass AND tgname = 'journal_entry_50_chain'),
  'journal_entry_50_chain is DEFERRABLE INITIALLY DEFERRED');

-- H7: nothing the backfill borrowed is left behind
SELECT is((SELECT count(*)::int FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname ILIKE '%backfill%'), 0, 'no backfill trigger remains');
SELECT is((SELECT count(*)::int FROM pg_policies WHERE policyname ILIKE '%backfill%'), 0, 'no backfill policy remains');
SELECT is((SELECT count(*)::int FROM pg_class WHERE relname ILIKE '%backfill%'), 0, 'no backfill relation remains');

SELECT * FROM finish();
ROLLBACK;
