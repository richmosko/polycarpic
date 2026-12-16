WITH m AS (
  SELECT r.id, r.posted_date d FROM public.raw_transaction r WHERE r.status = 'posted' AND r.payee_search @@ to_tsquery('simple', 'co:*')
  UNION SELECT e.id, e.posting_date FROM public.journal_entry e WHERE e.description_search @@ to_tsquery('simple', 'co:*')
  UNION SELECT e.id, e.posting_date FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id AND e.entity_id = l.entity_id WHERE l.memo_search @@ to_tsquery('simple', 'co:*'))
SELECT count(*) OVER () AS total, m.* FROM m ORDER BY d DESC LIMIT 8
