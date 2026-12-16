SELECT l.account_id, sum(l.base_amount) AS s
  FROM public.journal_line l JOIN public.journal_entry e ON e.id = l.entry_id
 WHERE l.entity_id = (:'ids'::uuid[])[1] AND e.posting_date <= DATE '2026-12-16'
 GROUP BY l.account_id
