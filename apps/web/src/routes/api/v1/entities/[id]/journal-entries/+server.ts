// New journal entry, Set opening balance and Adjust balance (POLY-211 ruling §4, POLY-216 §5): one body, kind `entry`, `opening` or `adjustment`. The order is the body (capped at 128 KiB),
// the rate limit, the entity id (malformed is 404), then one transaction. A refusal leaves nothing. The log carries ids and counts, never an amount, a text or an account.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { postAdjustment, postManualEntry, postOpeningBalance } from '@poly/ledger';
import { readCappedBody, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams, JOURNAL_BODY_MAX_BYTES, journalPostBody } from '../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../lib/server/journal.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readCappedBody(request, journalPostBody, JOURNAL_BODY_MAX_BYTES);
    limit('entry', locals, request);
    const ids = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const entityId = ids.data.id;
    try {
      const posted = await withSession(handle, (tx) =>
        body.kind === 'entry'
          ? postManualEntry(tx, entityId, { postingDate: body.postingDate, description: body.description, lines: body.lines })
          : body.kind === 'opening'
            ? postOpeningBalance(tx, entityId, { accountId: body.accountId, postingDate: body.postingDate, amount: body.amount })
            : postAdjustment(tx, entityId, body),
      );
      log.info('journal.manual_posted', { entity_id: entityId, entry_kind: body.kind, line_count: body.kind === 'entry' ? body.lines.length : 2 });
      return reply(201, posted);
    } catch (e) {
      const answer = await answerJournalRefusal(e, handle, entityId);
      if (answer) return answer;
      throw e;
    }
  });
