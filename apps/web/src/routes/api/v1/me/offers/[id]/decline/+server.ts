// Decline an offer sent to the caller's address (POLY-174 R3): final, and no fresh confirmation.
import { declineMyOffer } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { readBody, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { emptyBody } from '../../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    await readBody(request, emptyBody);
    limit('decline', locals, request);
    await declineMyOffer(handle, { id: params.id ?? '' });
    log.info('invitation.declined', { outcome: 'ok' });
    return reply(204);
  });
