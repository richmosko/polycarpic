// An entity's accounts (POLY-210 ruling §8): the add command for a manager or owner. The server derives the class, the side and the number. A viewer,
// a non-member and an unknown entity or parent all answer `not_found` (S22); any other failure is a logged 500.
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { createAccount, LedgerInputError, LedgerRefused } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { accountMade, createAccountBody, entityParams } from '../../../../../../lib/api/schemas.ts';
import { isBusy } from '../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

const entityOf = (params: { id?: string }): string | null => {
  const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
  return parsed.success ? parsed.data.id : null;
};

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, createAccountBody);
    limit('account', locals, request);
    const entityId = entityOf(params);
    if (!entityId) return refuse(404, 'not_found');
    try {
      const made = await withSession(handle, (tx) => createAccount(tx, entityId, body));
      log.info('account.created', { outcome: 'ok', entity_id: entityId });
      return reply(201, accountMade.parse(made));
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      if (e instanceof LedgerRefused) return refuse(404, 'not_found');
      if (e instanceof LedgerInputError) {
        if (e.code === 'bad_parent' || e.code === 'bad_tag' || e.code === 'bad_name' || e.code === 'reserved_name' || e.code === 'range_full' || e.code === 'too_deep') return refuse(422, e.code);
        if (e.code === 'duplicate') return refuse(409, 'duplicate');
        if (e.code === 'bad_id') return refuse(404, 'not_found');
      }
      throw e;
    }
  });
