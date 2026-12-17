// Possible duplicates of an adjustment (POLY-216 ruling R10, §5, SC10): advice for the Adjust balance dialog, never a control. A manager or owner only: a member
// below manager is 403, anyone else and any account that is not the entity's the one 404. It reads as the caller under row-level security and logs no query value.
import { HttpError } from '@poly/auth/web';
import { withEntityRead } from '@poly/db';
import { duplicateCandidates } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { duplicatesAnswer, duplicatesParams, duplicatesQuery } from '../../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../../lib/server/journal.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, url, request }) =>
  withHandle(locals, async (handle) => {
    limit('entry', locals, request);
    const ids = duplicatesParams.safeParse({ id: (params.id ?? '').toLowerCase(), ca: (params.ca ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const q = duplicatesQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return refuse(400, 'invalid');
    const { id: entityId, ca } = ids.data;
    try {
      const candidates = await withEntityRead(handle, (tx) => duplicateCandidates(tx, entityId, ca, q.data));
      return reply(200, duplicatesAnswer.parse({ candidates }));
    } catch (e) {
      const answer = await answerJournalRefusal(e, handle, entityId);
      if (answer) return answer;
      throw e;
    }
  });
