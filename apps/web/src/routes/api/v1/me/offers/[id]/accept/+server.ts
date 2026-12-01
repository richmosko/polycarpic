// Accept an offer sent to the caller's address (POLY-174 R3). With multi-factor authentication it needs a fresh Confirm it's you;
// without, it records consent and the first set-up seats.
import { acceptMyOffer } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { readBody, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { emptyBody } from '../../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    await readBody(request, emptyBody);
    limit('accept', locals, request);
    const done = await acceptMyOffer(handle, { id: params.id ?? '' });
    log.info('invitation.accepted', { outcome: 'ok', entity_id: done.entityId });
    return reply(200, done);
  });
