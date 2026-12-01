// The offers to the signed-in account's own address (POLY-174 R3).
import { listMyOffers } from '@poly/auth/web';
import { reply, withHandle } from '../../../../../lib/api/respond.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => withHandle(locals, async (handle) => reply(200, await listMyOffers(handle)));
