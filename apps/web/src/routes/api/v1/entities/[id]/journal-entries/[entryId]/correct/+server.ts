// Correct entry (POLY-211 ruling §4; POLY-219 ruling §4 for an imported entry): a reversal and a replacement, both or neither. An unknown, foreign or
// malformed entry id answers the entity's own 404 (SC6).
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { correctImportEntry, correctManualEntry, journalRefusalGate } from '@poly/ledger';
import { readCappedBody, refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { JOURNAL_BODY_MAX_BYTES, journalCorrectBody, journalCorrectParams } from '../../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../../lib/server/journal.ts';
import { isBusy } from '../../../../../../../../lib/server/busy.ts';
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
      const done = await withSession(handle, (tx) => (body.kind === 'import' ? correctImportEntry(tx, entityId, entryId, body) : correctManualEntry(tx, entityId, entryId, body)));
      log.info('journal.manual_corrected', { entity_id: entityId, entry_kind: body.kind });
      return reply(201, done);
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      // A commit-time import check that refused the replacement (a race only): the code alone, never the database's text (SC9).
      const gate = body.kind === 'import' ? journalRefusalGate(e)?.gate : undefined;
      if (gate !== undefined && gate !== 'G6') return refuse(409, 'import_check');
      const answer = await answerJournalRefusal(e, handle, entityId, entryId);
      if (answer) return answer;
      throw e;
    }
  });
