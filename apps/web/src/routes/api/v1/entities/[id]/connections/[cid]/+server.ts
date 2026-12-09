// Unlink a connection (POLY-194 ruling §4). The order is the limit (429), then the definer: its first check is the step-up (403), then the
// caller's standing (404, one answer for a viewer, a stranger, a locked seat, another's link, an unknown or an unlinked connection). The
// provider revoke is a worker job; this answers 202 once the connection is `unlinking` and its polling has stopped.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { ConnectionNotFound, StepUpRequired, unlinkConnection } from '@poly/import';
import { reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { connectionParams } from '../../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });
const ZERO = '00000000-0000-0000-0000-000000000000';

export const DELETE: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    limit('unlink', locals, request);
    const parsed = connectionParams.safeParse({ id: (params.id ?? '').toLowerCase(), cid: (params.cid ?? '').toLowerCase() });
    try {
      await withSession(handle, async (tx) => {
        // A malformed id still goes to the definer, with the zero uuid for both: a stale step-up answers 403 the same way, a fresh one 404.
        await unlinkConnection(tx, parsed.success ? parsed.data.id : ZERO, parsed.success ? parsed.data.cid : ZERO);
      });
    } catch (e) {
      if (e instanceof StepUpRequired) throw new HttpError(403, 'step_up_required');
      if (e instanceof ConnectionNotFound) throw new HttpError(404, 'not_found');
      throw e;
    }
    if (!parsed.success) throw new HttpError(404, 'not_found');
    log.info('connection.unlink_requested', { outcome: 'ok', entity_id: parsed.data.id });
    return reply(202, { id: parsed.data.cid, state: 'unlinking' });
  });
