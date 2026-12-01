// What an emailed link names for the signed-in account (POLY-174 R3, seceng O3): the token arrives in a body, is hashed here and is
// never logged or echoed. Every other case is one 404.
import { myOfferForToken } from '@poly/auth/web';
import { decodeInvitationToken, hashInvitationToken } from '@poly/tenancy';
import { readBody, refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { lookupBody } from '../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals, request }) =>
  withHandle(locals, async (handle) => {
    const { token } = await readBody(request, lookupBody);
    limit('lookup', locals, request);
    // 43 characters that are not 32 bytes in canonical base64url are no token.
    if (!decodeInvitationToken(token)) return refuse(404, 'not_found');
    const found = await myOfferForToken(handle, hashInvitationToken(token));
    return found ? reply(200, found) : refuse(404, 'not_found');
  });
