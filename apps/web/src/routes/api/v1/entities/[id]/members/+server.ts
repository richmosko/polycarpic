// An entity's members, as the caller may see them (POLY-129 R3).
import { myEntityMembers } from '@poly/auth/web';
import { refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import type { RequestHandler } from './$types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const id = (params.id ?? '').toLowerCase();
    // Not a uuid names nothing: the same 404, and the cast never sees it.
    const rows = UUID.test(id) ? await myEntityMembers(handle, id) : [];
    // A member always sees their own row, so no row means not a member: the same answer as for an id that names nothing (S8).
    if (rows.length === 0) return refuse(404, 'not_found');
    return reply(
      200,
      rows.map(({ userId, name, role, founder, me }) => ({ userId, name, role, founder, me })),
    );
  });
