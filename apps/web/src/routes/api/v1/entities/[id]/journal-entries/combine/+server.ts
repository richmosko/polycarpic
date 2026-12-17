// Combine posted imported entries (POLY-223 ruling §4): a reversal of each and one entry holding all their bank transactions, all or none. An id that is
// not this entity's live imported entry, of any kind, answers one 422 `combine_entries` body (P7, SC8); an unknown or foreign entity is the entity's 404.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { journalRefusalGate } from '@poly/ledger';
import { combineEntries } from '@poly/posting';
import { readCappedBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { JOURNAL_BODY_MAX_BYTES, journalCombineBody, entityParams } from '../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../lib/server/journal.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readCappedBody(request, journalCombineBody, JOURNAL_BODY_MAX_BYTES);
    limit('entry', locals, request);
    const id = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!id.success) throw new HttpError(404, 'not_found');
    const entityId = id.data.id;
    try {
      const done = await withSession(handle, (tx) => combineEntries(tx, entityId, body));
      // SC14: the entity, how many drafts moved and how many entries were combined; nothing else.
      log.info('journal.import_combined', { entity_id: entityId, draft_count: done.draftCount, entry_count: done.reversals.length });
      return reply(201, { reversals: done.reversals, entry: done.entry });
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      // A commit-time import check that refused (a race only): the code alone, never the database's text.
      const gate = journalRefusalGate(e)?.gate;
      if (gate !== undefined && gate !== 'G6') return refuse(409, 'import_check');
      const answer = await answerJournalRefusal(e, handle, entityId);
      if (answer) return answer;
      throw e;
    }
  });
