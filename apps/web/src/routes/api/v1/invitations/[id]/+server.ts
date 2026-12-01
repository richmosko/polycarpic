// Any owner withdraws an open invitation or offer (POLY-174 R3): its link stops working at once.
import { withdrawMyInvitation } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { reply, withHandle } from '../../../../../lib/api/respond.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const DELETE: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    await withdrawMyInvitation(handle, { id: params.id ?? '' });
    log.info('invitation.withdrawn', { outcome: 'ok' });
    return reply(204);
  });
