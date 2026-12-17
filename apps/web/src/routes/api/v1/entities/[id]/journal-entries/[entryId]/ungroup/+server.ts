// Ungroup a posted imported entry (POLY-222 ruling §5): a reversal and one entry per group, all or none. An unknown, foreign or malformed entry id
// answers the entity's own 404 (SC6); a group refusal carries the code and the 1-based group only.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { journalRefusalGate } from '@poly/ledger';
import { ungroupEntry } from '@poly/posting';
import { readCappedBody, refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { JOURNAL_BODY_MAX_BYTES, journalCorrectParams, journalUngroupBody } from '../../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../../lib/server/journal.ts';
import { isBusy } from '../../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readCappedBody(request, journalUngroupBody, JOURNAL_BODY_MAX_BYTES);
    limit('entry', locals, request);
    const ids = journalCorrectParams.safeParse({ id: (params.id ?? '').toLowerCase(), entryId: (params.entryId ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const { id: entityId, entryId } = ids.data;
    try {
      const done = await withSession(handle, (tx) => ungroupEntry(tx, entityId, entryId, body));
      // P17: the entity, how many drafts moved and how many entries were written; nothing else.
      const draftCount = body.groups.reduce((n, g) => n + g.rawTransactionIds.length, 0);
      log.info('journal.import_ungrouped', { entity_id: entityId, draft_count: draftCount, entry_count: done.entries.length });
      return reply(201, done);
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      // A commit-time import check that refused (a race only): the code alone, never the database's text (SC9).
      const gate = journalRefusalGate(e)?.gate;
      if (gate !== undefined && gate !== 'G6') return refuse(409, 'import_check');
      const answer = await answerJournalRefusal(e, handle, entityId, entryId);
      if (answer) return answer;
      throw e;
    }
  });
