// Sync now (POLY-204 ruling §3). The order is the limit (429 too_many), then the definer: the caller's standing (404, one answer for a viewer,
// a stranger, a locked seat, an unknown or a connection not linked), the link's health (409), an unanswered request (202, nothing written),
// the provider's allowance (429 provider_limit with the time it frees), then the request (202). The worker's poll answers it with a batch.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { ConnectionNotFound, LinkUnhealthy, requestSync } from '@poly/import';
import { reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { connectionParams, providerLimitRefusal, syncAnswer } from '../../../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    limit('sync', locals, request);
    const parsed = connectionParams.safeParse({ id: (params.id ?? '').toLowerCase(), cid: (params.cid ?? '').toLowerCase() });
    if (!parsed.success) throw new HttpError(404, 'not_found');
    const { id: entityId, cid } = parsed.data;
    let r;
    try {
      r = await withSession(handle, (tx) => requestSync(tx, entityId, cid));
    } catch (e) {
      if (e instanceof ConnectionNotFound) throw new HttpError(404, 'not_found');
      if (e instanceof LinkUnhealthy) throw new HttpError(409, 'link_unhealthy');
      throw e;
    }
    // R5: the log's outcome set is fixed (log.schema.json): queued and open are `ok`, a spent allowance is `refused`.
    log.info('connection.sync_requested', { outcome: r.outcome === 'provider_limit' ? 'refused' : 'ok', entity_id: entityId });
    if (r.outcome === 'provider_limit') return reply(429, providerLimitRefusal.parse({ code: 'provider_limit', retryAt: r.retryAt }));
    return reply(202, syncAnswer.parse({ id: cid, state: 'queued', requestedAt: r.at }));
  });
