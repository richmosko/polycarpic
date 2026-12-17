// Post one entry (POLY-191 ruling §5, addendum 8): the review dialog's Post (one row or a group, with the manager's lines), or a row's own
// Post (one row with its line and the basis it showed). The order is the body, the rate limit, then the database, all in one transaction, so a
// refusal leaves nothing.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { confirm, refusalOf } from '@poly/posting';
import { answerRefusal } from '../../../../../../../lib/api/posting.ts';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { entityParams, postBody } from '../../../../../../../lib/api/schemas.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, postBody);
    limit('post', locals, request);
    const ids = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const entityId = ids.data.id;
    try {
      const posted = await withSession(handle, (tx) => confirm(tx, entityId, body));
      return reply(200, { status: 'posted', journalNumber: posted.journalNumber });
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      const refusal = refusalOf(e);
      if (!refusal) throw e;
      if (refusal.gate) log.info('posting.gate_failed', { entity_id: entityId, gate: refusal.gate, draft_count: body.rows.length });
      return answerRefusal(refusal);
    }
  });
