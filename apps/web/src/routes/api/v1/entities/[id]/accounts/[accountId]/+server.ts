// Change or remove one account (POLY-210 ruling §8). PATCH takes exactly one of a name or an inactive state; DELETE removes an account nothing has
// used. A viewer, a non-member and an unknown entity or account answer `not_found` (S22).
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { LedgerInputError, LedgerRefused, removeAccount, renameAccount, setAccountInactive } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { accountParams, patchAccountBody } from '../../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

type Ids = { id: string; accountId: string };
const idsOf = (params: { id?: string; accountId?: string }): Ids | null => {
  const ids = accountParams.safeParse({ id: (params.id ?? '').toLowerCase(), accountId: (params.accountId ?? '').toLowerCase() });
  return ids.success ? ids.data : null;
};

/** A ledger refusal as the route answers it; anything else is rethrown (a logged 500). */
function answer(e: unknown, removing: boolean): Response {
  if (e instanceof LedgerRefused) return refuse(404, 'not_found');
  if (e instanceof LedgerInputError) {
    if (e.code === 'bad_name' || e.code === 'not_editable' || e.code === 'has_balance') return refuse(422, e.code);
    if (e.code === 'has_children') return refuse(removing ? 409 : 422, 'has_children');
    if (e.code === 'duplicate') return refuse(409, 'duplicate');
    if (e.code === 'in_use') return refuse(409, 'in_use');
    if (e.code === 'bad_id') return refuse(404, 'not_found');
  }
  throw e;
}

export const PATCH: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, patchAccountBody);
    limit('account', locals, request);
    const ids = idsOf(params);
    if (!ids) return refuse(404, 'not_found');
    try {
      await withSession(handle, (tx) => ('name' in body ? renameAccount(tx, ids.id, ids.accountId, body.name) : setAccountInactive(tx, ids.id, ids.accountId, body.inactive)));
      log.info('name' in body ? 'account.renamed' : body.inactive ? 'account.inactivated' : 'account.reactivated', { outcome: 'ok', entity_id: ids.id });
      return reply(200, { id: ids.accountId });
    } catch (e) {
      return answer(e, false);
    }
  });

export const DELETE: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    limit('account', locals, request);
    const ids = idsOf(params);
    if (!ids) return refuse(404, 'not_found');
    try {
      await withSession(handle, (tx) => removeAccount(tx, ids.id, ids.accountId));
      log.info('account.removed', { outcome: 'ok', entity_id: ids.id });
      return reply(204);
    } catch (e) {
      return answer(e, true);
    }
  });
