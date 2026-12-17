// Map a provider account to a custodial account, or unmap it (POLY-64 ruling §6; K21, K22, K24; POLY-220 §5). A manager's decision. A map that opens a feed
// range, and an unmap or remap that ends one, needs a fresh step-up: the definer takes it (SECURITY §4.2.1). The change writes its audit event from a trigger in
// the same transaction. A refusal of standing is `not_found` and nothing more; the dates' refusals are the 409s and the 422 of the ruling.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { LedgerInputError, LedgerRefused, mapProviderAccount } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { mapBody, providerAccountParams } from '../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../lib/server/journal.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const PATCH: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, mapBody);
    limit('map', locals, request);
    const ids = providerAccountParams.safeParse({ id: (params.id ?? '').toLowerCase(), pa: (params.pa ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    try {
      const account = await withSession(handle, (tx) =>
        mapProviderAccount(tx, ids.data.id, ids.data.pa, { custodialAccountId: body.custodialAccountId, ...(body.feedStart === undefined ? {} : { feedStart: body.feedStart }) }),
      );
      log.info('provider_account.mapped', { outcome: 'ok', entity_id: ids.data.id });
      return reply(200, account);
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      // Not a manager, no such account, or another entity's custodial account: one answer. Anything else is a logged 500, never not_found.
      if (e instanceof LedgerRefused) throw new HttpError(404, 'not_found');
      if (e instanceof LedgerInputError && e.code === 'step_up_required') throw new HttpError(403, 'step_up_required');
      const answer = await answerJournalRefusal(e, handle, ids.data.id);
      if (answer) return answer;
      throw e;
    }
  });
