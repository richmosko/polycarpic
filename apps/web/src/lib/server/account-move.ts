// The move routes' refusal table (POLY-212 §6, Addendum 1): one mapping for the preview and the move, so a refused move answers the same code at both.
import { LedgerInputError, LedgerRefused } from '@poly/ledger';
import { refuse } from '../api/respond.ts';

const UNPROCESSABLE = new Set(['not_editable', 'same_parent', 'cycle', 'bad_parent', 'wrong_class', 'bad_tag', 'contra_parent', 'range_full', 'too_deep', 'move_too_large']);
const CONFLICT = new Set(['preview_stale', 'duplicate', 'busy']);

/** A ledger refusal as the move routes answer it; null for anything else (the route rethrows it, a logged 500). */
export function answerMoveRefusal(e: unknown): Response | null {
  if (e instanceof LedgerRefused) return refuse(404, 'not_found');
  if (e instanceof LedgerInputError) {
    if (e.code === 'bad_id') return refuse(404, 'not_found');
    if (e.code === 'invalid') return refuse(400, 'invalid');
    if (UNPROCESSABLE.has(e.code)) return refuse(422, e.code as 'not_editable');
    if (CONFLICT.has(e.code)) return refuse(409, e.code as 'busy');
  }
  return null;
}
