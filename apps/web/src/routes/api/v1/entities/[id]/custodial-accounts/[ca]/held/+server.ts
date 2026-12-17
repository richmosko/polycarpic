// The bank rows a custodial account's feed ranges do not cover (POLY-220 ruling §5, V1): any member reads them, 25 a page, newest first. A non-member, an
// unknown id and a foreign account are the one 404. `before` is the cursor of the last row seen and appears in no log line.
import { HttpError } from '@poly/auth/web';
import { withEntityRead } from '@poly/db';
import { heldRows } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { feedStartParams, heldAnswer, heldQuery } from '../../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../../lib/server/journal.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, url, request }) =>
  withHandle(locals, async (handle) => {
    limit('entry', locals, request);
    const ids = feedStartParams.safeParse({ id: (params.id ?? '').toLowerCase(), ca: (params.ca ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const q = heldQuery.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return refuse(400, 'invalid');
    const { id: entityId, ca } = ids.data;
    try {
      const page = await withEntityRead(handle, (tx) => heldRows(tx, entityId, ca, q.data.before === undefined ? {} : { before: q.data.before }));
      return reply(200, heldAnswer.parse({ rows: page.rows, more: page.more }));
    } catch (e) {
      const answer = await answerJournalRefusal(e, handle, entityId);
      if (answer) return answer;
      throw e;
    }
  });
