// The export's shapes (POLY-110 ruling R2, R6, R7, R8), published first so the page is built against them. Types only: the code is in
// export.ts. Every journal number is a decimal string (a bigint as text), every hash is 64 lowercase hex characters.
import type { ChainHead } from './chain.ts';

export type { ChainHead };

/** The file's first line (R2), at most 4 KiB. `head` is null with `head_reason: 'no_posted_entries'` for an entity with no posted entry. */
export interface ExportHeader {
  format: 'polycarpic.export';
  format_version: 1;
  /** `name` is capped in the header (RV3), so the line stays within 4 KiB for any stored name. */
  entity: { id: string; type: string; name: string };
  /** ISO 8601 UTC with microseconds, `YYYY-MM-DDTHH:MM:SS.uuuuuuZ`: begin_export's own text, equal to the receipt's `at` (Addendum 1, item 9). */
  exported_at: string;
  /** The entity's write sequence at the snapshot, as text. */
  marker: string;
  head: { journal_number: string; entry_hash: string; alg_version: number } | null;
  head_reason: 'no_posted_entries' | null;
  /** `schema.table`, in emit order */
  tables: string[];
  counts: Record<string, number>;
  /** the sum of `counts`: the page's "records n of N" */
  rows: number;
}

/** POST /api/v1/entities/{id}/export. No body. 200 answers the file, chunked (no Content-Length, RV2), `application/x-ndjson`,
 * `Content-Disposition: attachment; filename="polycarpic-<entity uuid>-<YYYYMMDDTHHMMSSZ>.jsonl"`, `Cache-Control: no-store`. The stream
 * ends normally only after COMMIT; an error or a cancel after the first byte means no event and no mail (`#dropped`).
 * Refusals are `{code}` bodies: 401 unauthenticated; 403 cross_origin | second_step_required | step_up_required; 404 not_found (identical for
 * a viewer, a manager, a non-member, a locked owner and an unknown id); 422 export_too_large (nothing sent); 429 too_many (rate, the
 * per-process limit of 2, or an export already running on the entity); 500 for the rest. */
export const EXPORT_CONTENT_TYPE = 'application/x-ndjson';

/** POST /api/v1/entities/{id}/export/recheck: the body is the file's header object alone (the page reads the first line, at most 4 KiB).
 * Unknown keys are refused; `entity.name` is accepted and dropped. 413 too_large (over 4 KiB); 400 invalid. */
export type RecheckBody = ExportHeader;

export type RecheckCode = 'entry_unchained' | 'chain_orphan' | 'number_gap' | 'unknown_alg' | 'downgrade' | 'prev_mismatch' | 'hash_mismatch' | 'head_differs';

/** 200 body. Nothing from the file is echoed back. `journal_number` per result:
 * unchanged: the file's n; changed: the first breaking entry (n or lower) with a verifier code, null with `head_differs`;
 * not_reached: the ledger's current link count (below n); no_head, not_this_entity: null. */
export type RecheckResult =
  | { result: 'unchanged'; journal_number: string; code: null }
  | { result: 'changed'; journal_number: string; code: Exclude<RecheckCode, 'head_differs'> }
  | { result: 'changed'; journal_number: null; code: 'head_differs' }
  | { result: 'not_reached'; journal_number: string; code: null }
  | { result: 'no_head' | 'not_this_entity'; journal_number: null; code: null };

/** The receipt (R8): the latest visible `export.completed` event. `fileName` is rebuilt from the entity id and `at`. */
export interface LastExport {
  /** ISO 8601 UTC */
  at: string;
  actorUserId: string;
  fileName: string;
  /** 64 lowercase hex: the page shows this on `#done` and after a reload, and computes none itself (RV7) */
  sha256: string;
  bytes: number;
  head: ChainHead | null;
}

/** The page's counts (R8): current, read at load under RLS. Lots and Attachments rows appear only when their tables join the list. */
export interface ExportCard {
  accounts: number;
  journalEntries: number;
  rawImports: number;
  drafts: number;
  /** "N records in all", over the derived export list */
  total: number;
}

/** What `settings/export/+page.server.ts` gets from `exportPage(tx, entityId)`. */
export interface ExportPageData {
  card: ExportCard;
  lastExport: LastExport | null;
  /** The current head, null when the entity has no posted entry. */
  head: ChainHead | null;
  /** Entries posted since the last export's head (current number minus the receipt's); every current entry when the receipt has no head; null without a receipt. */
  entriesSince: number | null;
}

/** exportCounts(tx, entityId): the current row count of every exported table for the entity, read under the caller's row-level security (R8).
 * `byTable` is keyed by `schema.table` (`public.ledger_account`, `public.journal_entry`, `public.raw_transaction`, `public.draft`, …); `total` is the sum. */
export interface ExportCounts {
  byTable: Record<string, number>;
  total: number;
}
