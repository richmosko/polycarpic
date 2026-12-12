// Correct entry (POLY-211 ruling §4): a reversal and a replacement, both or neither. An unknown, foreign or malformed entry id answers the entity's own 404 (SC6).
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { correctManualEntry } from '@poly/ledger';
import { readCappedBody, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { JOURNAL_BODY_MAX_BYTES, journalCorrectBody, journalCorrectParams } from '../../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../../lib/server/journal.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readCappedBody(request, journalCorrectBody, JOURNAL_BODY_MAX_BYTES);
    limit('entry', locals, request);
    const ids = journalCorrectParams.safeParse({ id: (params.id ?? '').toLowerCase(), entryId: (params.entryId ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const { id: entityId, entryId } = ids.data;
    try {
      const done = await withSession(handle, (tx) => correctManualEntry(tx, entityId, entryId, body));
      log.info('journal.manual_corrected', { entity_id: entityId, entry_kind: body.kind });
      return reply(201, done);
    } catch (e) {
      const answer = await answerJournalRefusal(e, handle, entityId, entryId);
      if (answer) return answer;
      throw e;
    }
  });
