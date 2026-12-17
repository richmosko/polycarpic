// Post selected (D35, D38 to D42): one entry per row, each in its own session transaction. The answer is one outcome per row.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { postSelected, refusalOf } from '@poly/posting';
import { answerRefusal } from '../../../../../../../lib/api/posting.ts';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { entityParams, postSelectedBody } from '../../../../../../../lib/api/schemas.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, postSelectedBody);
    limit('post_selected', locals, request);
    const ids = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const entityId = ids.data.id;
    try {
      const results = await postSelected((fn) => withSession(handle, (tx) => fn(tx)), entityId, body.rows, {
        onFailure: (err) => log.error('web.error', { outcome: 'error', err, route: '/api/v1/entities/[id]/drafts/post-selected' }),
      });
      const count = (status: string) => results.filter((r) => r.status === status).length;
      log.info('posting.bulk', {
        entity_id: entityId,
        requested: results.length,
        count_posted: count('posted'),
        count_changed: count('changed'),
        count_already_posted: count('already_posted'),
        count_needs_review: count('needs_review'),
        count_not_attempted: count('not_attempted'),
        count_failed: count('failed'),
      });
      return reply(200, { results });
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      const refusal = refusalOf(e);
      if (!refusal) throw e;
      return answerRefusal(refusal);
    }
  });
