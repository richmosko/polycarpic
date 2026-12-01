// An entity's members, as the caller may see them (POLY-129 R3).
import { myEntityMembers } from '@poly/auth/web';
import { refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const id = (params.id ?? '').toLowerCase();
    const rows = (await myEntityMembers(handle)).filter((m) => m.entityId === id);
    // A member always sees their own row, so no row means not a member: the same answer as for an id that names nothing (S8).
    if (rows.length === 0) return refuse(404, 'not_found');
    return reply(
      200,
      rows.map(({ userId, name, role, founder, me }) => ({ userId, name, role, founder, me })),
    );
  });
