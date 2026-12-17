// Move the open feed's start, and preview a move (POLY-220 ruling §5). POST: a manager or owner with a fresh step-up (the definer takes it first), a date and a
// reason; a viewer is 403, a non-member, an unknown id and a foreign account the one 404. GET: a manager's read of what a move to `date` would offer and stop;
// it logs no date. Both answer through the journal routes' refusal table.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withEntityRead, withSession } from '@poly/db';
import { feedPreview, moveFeedStart } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { feedPreviewAnswer, feedPreviewQuery, feedStartAnswer, feedStartBody, feedStartParams } from '../../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../../lib/server/journal.ts';
import { isBusy } from '../../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, feedStartBody);
    limit('map', locals, request);
    const ids = feedStartParams.safeParse({ id: (params.id ?? '').toLowerCase(), ca: (params.ca ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const { id: entityId, ca } = ids.data;
    try {
      const feedStart = await withSession(handle, (tx) => moveFeedStart(tx, entityId, ca, body));
      log.info('custodial_feed.moved', { outcome: 'ok', entity_id: entityId });
      return reply(200, feedStartAnswer.parse({ feedStart }));
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      const answer = await answerJournalRefusal(e, handle, entityId);
      if (answer) return answer;
      throw e;
    }
  });

export const GET: RequestHandler = ({ locals, params, url, request }) =>
  withHandle(locals, async (handle) => {
    limit('entry', locals, request);
    const ids = feedStartParams.safeParse({ id: (params.id ?? '').toLowerCase(), ca: (params.ca ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const q = feedPreviewQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return refuse(400, 'invalid');
    const { id: entityId, ca } = ids.data;
    try {
      const counts = await withEntityRead(handle, (tx) => feedPreview(tx, entityId, ca, q.data.date));
      return reply(200, feedPreviewAnswer.parse(counts));
    } catch (e) {
      const answer = await answerJournalRefusal(e, handle, entityId);
      if (answer) return answer;
      throw e;
    }
  });
