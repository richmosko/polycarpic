// Save a draft without posting (D45, D46): the manager's lines and memo, a return to the rule's choice, and optionally a rule from this row.
import { HttpError } from '@poly/auth/web';
import { withSession } from '@poly/db';
import { refusalOf, save } from '@poly/posting';
import { answerRefusal } from '../../../../../../../lib/api/posting.ts';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { draftParams, saveBody } from '../../../../../../../lib/api/schemas.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, saveBody);
    limit('save', locals, request);
    const ids = draftParams.safeParse({ id: (params.id ?? '').toLowerCase(), rawTransactionId: (params.rawTransactionId ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    try {
      const saved = await withSession(handle, (tx) => save(tx, ids.data.id, ids.data.rawTransactionId, body));
      return reply(200, { draftVersion: saved.draftVersion });
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      const refusal = refusalOf(e);
      if (!refusal) throw e;
      return answerRefusal(refusal);
    }
  });
