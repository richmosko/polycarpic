// How the two journal-entry routes answer a refusal (POLY-211 ruling §4, Addendum 1 SC6, SC8). One 404 for an entity or an entry the caller cannot see, 403 for a
// member below manager, and an error body that is the code plus only the additions the ruling names: `line`, `journalNumber`, `by` with `at`, `group`.
import { withSession } from '@poly/db';
import { correctionOf, LedgerForbidden, LedgerInputError, LedgerRefused } from '@poly/ledger';
import { memberNames } from '@poly/posting';
import { refuse, reply } from '../api/respond.ts';

/**
 * The answer for a refusal thrown by a journal write, or null when it is not one (the caller rethrows: a 500). `entryId` is set on a correction, so an
 * `already_corrected` can say who corrected it and when; those are read in a second transaction, as the caller, and a read that finds nothing leaves the bare code.
 */
export async function answerJournalRefusal(e: unknown, handle: string, entityId: string, entryId?: string): Promise<Response | null> {
  if (e instanceof LedgerRefused) return refuse(404, 'not_found');
  if (e instanceof LedgerForbidden) return refuse(403, 'forbidden');
  if (!(e instanceof LedgerInputError)) return null;
  switch (e.code) {
    case 'invalid':
    case 'bad_text':
    case 'bad_amount':
    case 'bad_date':
    case 'too_few_lines':
    case 'too_many_lines':
      return refuse(400, 'invalid');
    case 'bad_id':
      return refuse(404, 'not_found');
    case 'unbalanced':
      return refuse(422, 'unbalanced');
    case 'future_date':
      return refuse(422, 'future_date');
    case 'not_correctable':
      return refuse(422, 'not_correctable');
    case 'unchanged':
      return refuse(422, 'unchanged');
    case 'inactive_account':
    case 'not_postable':
      return reply(422, e.group === undefined ? { code: e.code, line: e.line } : { code: e.code, group: e.group });
    // POLY-222 SC6: the code and only the 1-based group the caller sent, never an id or an amount.
    case 'ungroup_groups':
      return reply(422, e.group === undefined ? { code: e.code } : { code: e.code, group: e.group });
    case 'ungroup_unmatched':
      return refuse(409, e.code);
    // POLY-223 §4, P7: one body for every id that is not this entity's live imported entry, two dates, no bank line, or too many drafts.
    case 'combine_entries':
      return refuse(422, e.code);
    case 'not_adjustable':
      return refuse(422, e.code);
    case 'before_feed':
      return reply(409, { code: e.code, feedStart: e.feedStart, ...(e.bound === undefined ? {} : { bound: e.bound }) });
    case 'in_feed_range':
      return reply(409, { code: e.code, feedStart: e.feedStart });
    // POLY-220 SC10: the code and only a date or Journal ID the manager already reads on the card or on Posted.
    case 'hand_entry_after':
      return reply(409, { code: 'hand_entry_after', ...(e.date === undefined ? {} : { date: e.date }), ...(e.journalNumber === undefined ? {} : { journalNumber: e.journalNumber }) });
    case 'import_posted':
      return reply(409, { code: 'import_posted', ...(e.date === undefined ? {} : { date: e.date }) });
    case 'feed_open':
    case 'feed_overlap':
    case 'link_unavailable':
      return refuse(409, e.code);
    case 'step_up_required':
      return refuse(403, 'step_up_required');
    case 'opening_exists':
      return reply(409, { code: 'opening_exists', journalNumber: e.journalNumber });
    case 'already_corrected': {
      // A combine names the original it found reversed (POLY-223 §4): its Journal ID, and who reversed it and when, read for that original.
      const target = entryId ?? e.entryId;
      const named = e.journalNumber === undefined ? {} : { journalNumber: e.journalNumber };
      if (target === undefined) return reply(409, { code: 'already_corrected', ...named });
      const by = await withSession(handle, async (tx) => {
        const c = await correctionOf(tx, entityId, target);
        if (!c) return null;
        const name = (await memberNames(tx, entityId)).get(c.actorId);
        return { by: name === undefined ? { kind: 'former' as const } : { kind: 'member' as const, name }, at: c.postedAt };
      });
      return reply(409, by ? { code: 'already_corrected', ...named, by: by.by, at: by.at } : { code: 'already_corrected', ...named });
    }
    default:
      return null;
  }
}
