// Marks the caller's own notices read (POLY-174 A1); another recipient's id changes nothing.
import { markMyNoticesRead } from '@poly/auth/web';
import { readBody, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { noticesReadBody } from '../../../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals, request }) =>
  withHandle(locals, async (handle) => {
    const { ids } = await readBody(request, noticesReadBody);
    await markMyNoticesRead(handle, ids);
    return reply(204);
  });
