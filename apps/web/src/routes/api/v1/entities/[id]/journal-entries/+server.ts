// New journal entry, Set opening balance and Adjust balance (POLY-211 ruling §4, POLY-216 §5): one body, kind `entry`, `opening` or `adjustment`. The order is the body (capped at 128 KiB),
// the rate limit, the entity id (malformed is 404), then one transaction. A refusal leaves nothing. The log carries ids and counts, never an amount, a text or an account.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withEntityRead, withSession } from '@poly/db';
import { journalEntries, postAdjustment, postManualEntry, postOpeningBalance } from '@poly/ledger';
import { readCappedBody, refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams, JOURNAL_BODY_MAX_BYTES, journalList, journalPostBody } from '../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../lib/server/journal.ts';
import { answerLedgerRead, q } from '../../../../../../lib/server/ledger-read.ts';
import { isBusy } from '../../../../../../lib/server/busy.ts';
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
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      const answer = await answerJournalRefusal(e, handle, entityId);
      if (answer) return answer;
      throw e;
    }
  });

// The General Ledger's Journal entries tab (POLY-206 inventory §3.3; seceng G1–G11): viewer and up, every entry dated in [from, to] (reversals
// included), sorted and paged; `focus` returns the page holding that entry of this entity, anything else is ignored. The read gates on the
// entity before it checks a query value (a bad one is 400 `invalid`). A successful read logs nothing.
export const GET: RequestHandler = ({ locals, params, request, url }) =>
  withHandle(locals, async (handle) => {
    limit('ledger_read', locals, request);
    const ids = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!ids.success) return refuse(404, 'not_found');
    const query = { from: q(url, 'from'), to: q(url, 'to'), sort: q(url, 'sort'), page: q(url, 'page'), size: q(url, 'size'), focus: q(url, 'focus') };
    try {
      const list = await withEntityRead(handle, (tx) => journalEntries(tx, ids.data.id, query));
      return reply(200, journalList.parse(list));
    } catch (e) {
      return answerLedgerRead(e);
    }
  });
