// An owner lowers or removes another member (POLY-129 R3). Lower only: the schema and the command both refuse a raise.
import { lowerMyMember, removeMyMember } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { readBody, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { lowerMemberBody } from '../../../../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const PATCH: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const { role } = await readBody(request, lowerMemberBody);
    const entity = params.id ?? '';
    const after = await lowerMyMember(handle, { entity, user: params.userId ?? '', role });
    log.info('membership.lowered', { outcome: 'ok', entity_id: after.entityId });
    const { userId, name, founder, me, withdrawnOffer } = after;
    return reply(200, { userId, name, role: after.role, founder, me, withdrawnOffer });
  });

export const DELETE: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const entity = params.id ?? '';
    const removed = await removeMyMember(handle, { entity, user: params.userId ?? '' });
    log.info('membership.removed', { outcome: 'ok', entity_id: entity.toLowerCase() });
    return reply(200, removed);
  });
