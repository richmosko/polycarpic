// The caller's notices about the invitations and offers they sent (POLY-174 A1).
import { listMyNotices } from '@poly/auth/web';
import { reply, withHandle } from '../../../../../lib/api/respond.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => withHandle(locals, async (handle) => reply(200, await listMyNotices(handle)));
