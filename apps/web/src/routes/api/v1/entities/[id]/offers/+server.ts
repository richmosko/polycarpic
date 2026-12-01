// An offer of a higher role to a seated member (POLY-174 R3): the member accepts it, or the role does not change.
import { offerMyMemberRole } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { readBody, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { offerBody } from '../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const { userId, role } = await readBody(request, offerBody);
    limit('send', locals, request);
    const entity = params.id ?? '';
    const made = await offerMyMemberRole(handle, { entity, user: userId, role });
    log.info('invitation.offered', { outcome: 'ok', entity_id: entity.toLowerCase() });
    return reply(201, made);
  });
