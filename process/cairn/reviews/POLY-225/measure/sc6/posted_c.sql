WITH ent AS (SELECT unnest(:'ids'::uuid[]) AS eid),
me AS (
  SELECT x.entity_id, x.id FROM ent CROSS JOIN LATERAL (
    SELECT e.entity_id, e.id FROM public.journal_entry e WHERE e.entity_id = ent.eid AND e.description_search @@ to_tsquery('simple'::regconfig, 'co:*')
    UNION
    SELECT l.entity_id, l.entry_id FROM public.journal_line l WHERE l.entity_id = ent.eid AND l.memo_search @@ to_tsquery('simple'::regconfig, 'co:*')
    OFFSET 0) x
), unit AS (
  SELECT 'bank'::text AS kind, r.entity_id, r.id, d.entry_id, r.posted_date, r.payee AS label, r.amount
    FROM ent CROSS JOIN LATERAL (SELECT r.* FROM public.raw_transaction r WHERE r.entity_id = ent.eid AND r.status = 'posted' OFFSET 0) r
    JOIN public.draft d ON d.entity_id = r.entity_id AND d.raw_transaction_id = r.id
   WHERE d.entry_id IS NOT NULL
     AND (r.payee_search @@ to_tsquery('simple'::regconfig, 'co:*') OR EXISTS (SELECT 1 FROM me WHERE me.entity_id = d.entity_id AND me.id = d.entry_id))
  UNION ALL
  SELECT 'hand'::text, e.entity_id, e.id, e.id, e.posting_date, e.description,
         (SELECT sum(l.native_amount) FROM public.journal_line l WHERE l.entity_id = e.entity_id AND l.entry_id = e.id AND l.native_amount > 0)
    FROM public.journal_entry e
    JOIN me ON me.entity_id = e.entity_id AND me.id = e.id
   WHERE e.entity_id = ANY(:'ids'::uuid[]) AND e.source_ref IN ('manual', 'opening', 'adjustment')
)
SELECT u.kind, u.entity_id, u.id, u.entry_id, u.posted_date::text, j.journal_number::text, count(*) OVER ()::text AS total
  FROM unit u
  JOIN public.journal_entry j ON j.entity_id = u.entity_id AND j.id = u.entry_id
 WHERE j.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.journal_entry rv WHERE rv.entity_id = j.entity_id AND rv.reverses_entry_id = j.id)
 ORDER BY u.posted_date DESC, j.journal_number DESC, u.label, u.amount, u.id
 LIMIT 8
