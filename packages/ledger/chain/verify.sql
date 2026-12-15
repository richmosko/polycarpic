-- Ledger chain verifier, alg_version 1 and 2 (POLY-109, POLY-223; ENCODING.md in this folder). One SELECT, one parameter ($1: an entity id),
-- no trailing semicolon. app.verify_chain() and app.recheck_export() embed this file byte for byte, and the restore drill prepares it from the
-- checkout when the restored instance has the link table (verify-v1.sql otherwise). It is written from the spec and shares no code with the
-- trigger that writes the chain. Every table read is filtered on the entity first. Each entry's canonical form is built at the version of its
-- own chain row: the originals block (E14, E15...) is present only at version 2. A link row that no version-2 hash covers is a hash_mismatch.
-- One row for a live entity (entity_id, verdict, journal_number, entries); no row for an unknown or tombstoned id.
WITH live AS (
  SELECT e.id FROM public.entity e WHERE e.id = $1 AND e.purged_at IS NULL
),
counter AS (
  SELECT c.last_number, c.head_number, c.head_hash FROM public.entity_journal_counter c WHERE c.entity_id = $1
),
seed AS (
  SELECT pg_catalog.sha256(pg_catalog.convert_to('polycarpic.ledger.chain.seed.v1', 'UTF8') || pg_catalog.uuid_send($1)) AS hash
),
posted AS (
  SELECT j.id, j.journal_number,
         (SELECT pg_catalog.string_agg(
                   CASE WHEN f.v IS NULL THEN pg_catalog.decode('ffffffff', 'hex')
                        ELSE pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(f.v, 'UTF8'))) || pg_catalog.convert_to(f.v, 'UTF8') END,
                   ''::bytea ORDER BY f.n)
            FROM (VALUES
              (1, coalesce(ver.alg_version, 1)::text),
              (2, j.entity_id::text),
              (3, j.journal_number::text),
              (4, j.id::text),
              (5, CASE WHEN pg_catalog.isfinite(j.posting_date)
                       THEN (EXTRACT(YEAR FROM j.posting_date))::int::text || pg_catalog.to_char(j.posting_date::timestamp, '-MM-DD')
                       ELSE j.posting_date::text END),
              (6, j.description),
              (7, j.actor_kind),
              (8, j.actor_id::text),
              (9, j.reverses_entry_id::text),
              (10, j.replaces_entry_id::text),
              (11, j.source_ref),
              (12, CASE WHEN pg_catalog.isfinite(j.created_at)
                        THEN (EXTRACT(YEAR FROM (j.created_at AT TIME ZONE 'UTC')))::int::text
                             || pg_catalog.to_char(j.created_at AT TIME ZONE 'UTC', '-MM-DD"T"HH24:MI:SS.US"Z"')
                        ELSE j.created_at::text END),
              (13, own.line_count::text)
            ) AS f(n, v)
         ) || coalesce(orig.bytes, ''::bytea) || coalesce(own.bytes, ''::bytea) AS canonical
    FROM public.journal_entry j
    LEFT JOIN LATERAL (
     SELECT h.alg_version FROM public.journal_chain h WHERE h.entity_id = $1 AND h.entry_id = j.id
   ) AS ver ON true
   CROSS JOIN LATERAL (
     SELECT CASE WHEN ver.alg_version = 2 THEN
              pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(pg_catalog.count(*)::text, 'UTF8')))
              || pg_catalog.convert_to(pg_catalog.count(*)::text, 'UTF8')
              || coalesce(pg_catalog.string_agg(
                   pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(o.original_id::text, 'UTF8')))
                   || pg_catalog.convert_to(o.original_id::text, 'UTF8'),
                   ''::bytea ORDER BY o.original_id), ''::bytea)
            END AS bytes
       FROM public.journal_entry_original o
      WHERE o.entity_id = $1 AND o.entry_id = j.id
   ) AS orig
   CROSS JOIN LATERAL (
     SELECT pg_catalog.count(*) FILTER (WHERE f.n = 1) AS line_count,
            pg_catalog.string_agg(
              CASE WHEN f.v IS NULL THEN pg_catalog.decode('ffffffff', 'hex')
                   ELSE pg_catalog.int4send(pg_catalog.octet_length(pg_catalog.convert_to(f.v, 'UTF8'))) || pg_catalog.convert_to(f.v, 'UTF8') END,
              ''::bytea ORDER BY l.line_no, l.id, f.n) AS bytes
       FROM public.journal_line l
      CROSS JOIN LATERAL (VALUES
        (1, l.line_no::text),
        (2, l.id::text),
        (3, l.entry_id::text),
        (4, l.entity_id::text),
        (5, l.account_id::text),
        (6, l.currency),
        (7, l.native_amount::text),
        (8, l.base_amount::text),
        (9, l.fx_rate::text),
        (10, l.memo)
      ) AS f(n, v)
      WHERE l.entry_id = j.id
   ) AS own
   WHERE j.entity_id = $1
),
chained AS (
  SELECT h.entry_id, h.journal_number, h.alg_version, h.prev_hash, h.entry_hash FROM public.journal_chain h WHERE h.entity_id = $1
),
pairs AS (
  SELECT p.id AS posted_id, p.journal_number AS posted_number, p.canonical,
         c.journal_number AS link_number, c.alg_version, c.prev_hash, c.entry_hash
    FROM posted p FULL JOIN chained c ON c.entry_id = p.id
),
links AS (
  SELECT l.*,
         pg_catalog.row_number() OVER w AS place,
         pg_catalog.lag(l.entry_hash) OVER w AS hash_before,
         pg_catalog.max(l.alg_version) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS alg_before
    FROM pairs l
   WHERE l.link_number IS NOT NULL
  WINDOW w AS (ORDER BY l.link_number)
),
findings AS (
  SELECT p.posted_number AS at, 1 AS rank, 'entry_unchained' AS code FROM pairs p WHERE p.link_number IS NULL
  UNION ALL
  SELECT k.link_number, 2, 'chain_orphan' FROM links k WHERE k.posted_number IS DISTINCT FROM k.link_number
  UNION ALL
  SELECT k.place, 3, 'number_gap' FROM links k WHERE k.link_number <> k.place
  UNION ALL
  SELECT k.link_number, 4, 'unknown_alg' FROM links k WHERE k.alg_version NOT IN (1, 2)
  UNION ALL
  SELECT k.link_number, 5, 'downgrade' FROM links k WHERE k.alg_version < k.alg_before
  UNION ALL
  SELECT k.link_number, 6, 'prev_mismatch' FROM links k WHERE k.prev_hash <> coalesce(k.hash_before, (SELECT s.hash FROM seed s))
  UNION ALL
  SELECT k.link_number, 7, 'hash_mismatch' FROM links k
   WHERE k.posted_id IS NOT NULL AND k.entry_hash <> pg_catalog.sha256(k.prev_hash || k.canonical)
  UNION ALL
  SELECT coalesce(j.journal_number, 1), 7, 'hash_mismatch'
    FROM public.journal_entry_original o
    LEFT JOIN public.journal_entry j ON j.entity_id = $1 AND j.id = o.entry_id
    LEFT JOIN public.journal_chain h ON h.entity_id = $1 AND h.entry_id = o.entry_id
   WHERE o.entity_id = $1 AND (j.id IS NULL OR h.alg_version IS DISTINCT FROM 2)
),
first_break AS (
  SELECT f.at, f.code FROM findings f ORDER BY f.at, f.rank LIMIT 1
),
tip AS (
  SELECT (SELECT pg_catalog.count(*) FROM links) AS length,
         coalesce((SELECT k.entry_hash FROM links k ORDER BY k.link_number DESC LIMIT 1), (SELECT s.hash FROM seed s)) AS hash
),
judged AS (
  SELECT live.id AS entity_id,
         CASE
           WHEN c.last_number IS NULL THEN 'no_counter'
           WHEN b.code IS NOT NULL THEN b.code
           WHEN c.head_number <> t.length OR c.head_number <> c.last_number OR c.head_hash IS DISTINCT FROM t.hash THEN 'head_mismatch'
           ELSE 'ok'
         END AS verdict,
         b.at AS broken_at,
         c.head_number
    FROM live
    LEFT JOIN counter c ON true
    LEFT JOIN first_break b ON true
   CROSS JOIN tip t
)
SELECT d.entity_id,
       d.verdict::text AS verdict,
       CASE d.verdict WHEN 'ok' THEN NULL WHEN 'no_counter' THEN NULL WHEN 'head_mismatch' THEN d.head_number ELSE d.broken_at END::bigint AS journal_number,
       (SELECT pg_catalog.count(*) FROM posted)::bigint AS entries
  FROM judged d
