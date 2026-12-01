// An entity's invitations (POLY-174 R3): the owner's list, and a send to an address. The step-up, the role and the caps are the
// database's; a send answers the same with or without an account at the address.
import { inviteToMyEntity, myEntityInvitations } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { readBody, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { inviteBody } from '../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const rows = await myEntityInvitations(handle, params.id ?? '');
    return reply(200, rows.map(({ entityId: _, ...row }) => row));
  });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const { email, role } = await readBody(request, inviteBody);
    limit('send', locals, request);
    const entity = params.id ?? '';
    const made = await inviteToMyEntity(handle, { entity, email, role });
    log.info('invitation.sent', { outcome: 'ok', entity_id: entity.toLowerCase() });
    return reply(201, made);
  });
