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
    // SC9: the line is the attribution (the request row's requester is overwritten on a re-stamp). The log's outcome set is fixed:
    // queued and open are `ok`, a spent allowance and an unhealthy link `refused`, a refusal of standing `denied`.
    const line = (outcome: 'ok' | 'refused' | 'denied') =>
      log.info('connection.sync_requested', { outcome, ...(locals.session ? { user_id: locals.session.user.id } : {}), entity_id: entityId, connection_id: cid });
    let r;
    try {
      r = await withSession(handle, (tx) => requestSync(tx, entityId, cid));
    } catch (e) {
      if (e instanceof ConnectionNotFound) {
        line('denied');
        throw new HttpError(404, 'not_found');
      }
      if (e instanceof LinkUnhealthy) {
        line('refused');
        throw new HttpError(409, 'link_unhealthy');
      }
      throw e;
    }
    line(r.outcome === 'provider_limit' ? 'refused' : 'ok');
    if (r.outcome === 'provider_limit') return reply(429, providerLimitRefusal.parse({ code: 'provider_limit', retryAt: r.retryAt }));
    return reply(202, syncAnswer.parse({ id: cid, state: 'queued', requestedAt: r.at }));
  });
