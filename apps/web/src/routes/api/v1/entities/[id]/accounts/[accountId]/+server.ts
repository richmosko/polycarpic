// Change or remove one account (POLY-210 ruling §8). PATCH takes exactly one of a name, an inactive state, or (POLY-215 ruling §3) Edit's name
// and contra flag together; DELETE removes an account nothing has used. A viewer, a non-member and an unknown entity or account answer `not_found` (S22).
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { editAccount, LedgerInputError, LedgerRefused, removeAccount, renameAccount, setAccountInactive } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { accountParams, patchAccountBody } from '../../../../../../../lib/api/schemas.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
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
  // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter (the lifecycle trigger takes it first).
  if (isBusy(e)) return refuse(409, 'busy');
  if (e instanceof LedgerRefused) return refuse(404, 'not_found');
  if (e instanceof LedgerInputError) {
    if (e.code === 'bad_name' || e.code === 'reserved_name' || e.code === 'not_editable' || e.code === 'has_balance' || e.code === 'parent_inactive') return refuse(422, e.code);
    if (e.code === 'has_children') return refuse(removing ? 409 : 422, 'has_children');
    if (e.code === 'duplicate') return refuse(409, 'duplicate');
    if (e.code === 'in_use') return refuse(409, 'in_use');
    if (e.code === 'contra_has_entries' || e.code === 'contra_has_children') return refuse(409, e.code);
    if (e.code === 'contra_parent') return refuse(422, 'contra_parent');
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
      if ('contra' in body) {
        await withSession(handle, (tx) => editAccount(tx, ids.id, ids.accountId, { name: body.name, contra: body.contra }));
        log.info('account.edited', { outcome: 'ok', entity_id: ids.id });
        return reply(200, { id: ids.accountId });
      }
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
