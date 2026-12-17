// Move an account (POLY-212 §2, §6): under `parentId`, with the preview's `expect`; the app assigns every number. Managers and owners; anyone else,
// a viewer included, gets the one 404. Numbers that changed since the preview are `preview_stale` (409) and nothing is written.
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { moveAccount } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { accountMoved, accountParams, moveAccountBody } from '../../../../../../../../lib/api/schemas.ts';
import { answerMoveRefusal } from '../../../../../../../../lib/server/account-move.ts';
import { isBusy } from '../../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, moveAccountBody);
    limit('account', locals, request);
    const ids = accountParams.safeParse({ id: (params.id ?? '').toLowerCase(), accountId: (params.accountId ?? '').toLowerCase() });
    if (!ids.success) return refuse(404, 'not_found');
    try {
      const done = await withSession(handle, (tx) => moveAccount(tx, ids.data.id, ids.data.accountId, body.parentId.toLowerCase(), body.expect));
      log.info('account.moved', { outcome: 'ok', entity_id: ids.data.id, accounts: done.rows.length });
      return reply(200, accountMoved.parse(done));
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      const answer = answerMoveRefusal(e);
      if (answer) return answer;
      throw e;
    }
  });
