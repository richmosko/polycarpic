// How the two journal-entry routes answer a refusal (POLY-211 ruling §4, Addendum 1 SC6, SC8). One 404 for an entity or an entry the caller cannot see, 403 for a
// member below manager, and an error body that is the code plus only the additions the ruling names: `line`, `journalNumber`, `by` with `at`.
import { withSession } from '@poly/db';
import { chartTree, correctionOf, LedgerForbidden, LedgerInputError, LedgerRefused } from '@poly/ledger';
import { memberNames } from '@poly/posting';
import { refuse, reply } from '../api/respond.ts';

/** A 42501 anywhere in the cause chain: the database refusing this caller (the stamp's row-policy text, for a role lost mid-request). */
function deniedByDatabase(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && typeof x === 'object' && i < 5; x = (x as { cause?: unknown }).cause, i++) {
    if ((x as { code?: unknown }).code === '42501') return true;
  }
  return false;
}

/**
 * The answer for a refusal thrown by a journal write, or null when it is not one (the caller rethrows: a 500). `entryId` is set on a correction, so an
 * `already_corrected` can say who corrected it and when; those are read in a second transaction, as the caller, and a read that finds nothing leaves the bare code.
 */
export async function answerJournalRefusal(e: unknown, handle: string, entityId: string, entryId?: string): Promise<Response | null> {
  if (e instanceof LedgerRefused) return refuse(404, 'not_found');
  if (e instanceof LedgerForbidden) return refuse(403, 'forbidden');
  if (deniedByDatabase(e)) {
    // The role changed between the read and the write: say what the database says now, by reading it, never by the text.
    // chartTree answers any member and refuses a non-member alike; its `canEdit` is the manager test.
    try {
      const tree = await withSession(handle, (tx) => chartTree(tx, entityId));
      return tree.canEdit ? null : refuse(403, 'forbidden');
    } catch (again) {
      if (again instanceof LedgerRefused) return refuse(404, 'not_found');
      throw again;
    }
  }
  if (!(e instanceof LedgerInputError)) return null;
  switch (e.code) {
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
    case 'inactive_account':
    case 'not_postable':
      return reply(422, { code: e.code, line: e.line });
    case 'opening_exists':
      return reply(409, { code: 'opening_exists', journalNumber: e.journalNumber });
    case 'already_corrected': {
      if (entryId === undefined) return refuse(409, 'already_corrected');
      const by = await withSession(handle, async (tx) => {
        const c = await correctionOf(tx, entityId, entryId);
        if (!c) return null;
        const name = (await memberNames(tx, entityId)).get(c.actorId);
        return { by: name === undefined ? { kind: 'former' as const } : { kind: 'member' as const, name }, at: c.postedAt };
      });
      return reply(409, by ? { code: 'already_corrected', by: by.by, at: by.at } : { code: 'already_corrected' });
    }
    default:
      return null;
  }
}
