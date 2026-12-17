// Move preview (POLY-212 §6): what moving the account under `?parentId=` would do, every old and new number, the Allocation notice and the `expect`
// that Save sends back. Managers and owners; anyone else, a viewer included, gets the one 404. A refused move answers its own code.
import { withEntityRead } from '@poly/db';
import { moveAccountPreview } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { accountParams, movePreview, movePreviewQuery } from '../../../../../../../../lib/api/schemas.ts';
import { answerMoveRefusal } from '../../../../../../../../lib/server/account-move.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, url, request }) =>
  withHandle(locals, async (handle) => {
    limit('account', locals, request);
    const q = movePreviewQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return refuse(400, 'invalid');
    const ids = accountParams.safeParse({ id: (params.id ?? '').toLowerCase(), accountId: (params.accountId ?? '').toLowerCase() });
    if (!ids.success) return refuse(404, 'not_found');
    try {
      const plan = await withEntityRead(handle, (tx) => moveAccountPreview(tx, ids.data.id, ids.data.accountId, q.data.parentId.toLowerCase()));
      return reply(200, movePreview.parse(plan));
    } catch (e) {
      const answer = answerMoveRefusal(e);
      if (answer) return answer;
      throw e;
    }
  });
