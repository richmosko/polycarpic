// The bank's categories and the entity's mapping of them (POLY-65 ruling §8, Addendum 3): the list for any member, and the map, remap or clear
// command for a manager or owner. A viewer, a non-member and an unknown entity or account answer `not_found` (S22). The bank's text is not logged.
import { createLogger } from '@poly/config/log';
import { withEntityRead, withSession } from '@poly/db';
import { bankCategories, BankCategoryBadAccount, BankCategoryRefused, BankCategoryStale, setBankCategory } from '@poly/posting';
import { readBody, refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams, providerCategoryList, providerCategoryMapped, putProviderCategoryBody } from '../../../../../../lib/api/schemas.ts';
import { isBusy } from '../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

const entityOf = (params: { id?: string }): string | null => {
  const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
  return parsed.success ? parsed.data.id : null;
};

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const entityId = entityOf(params);
    if (!entityId) return refuse(404, 'not_found');
    try {
      const list = await withEntityRead(handle, (tx) => bankCategories(tx, entityId));
      return reply(200, providerCategoryList.parse(list));
    } catch (e) {
      if (e instanceof BankCategoryRefused) return refuse(404, 'not_found');
      throw e;
    }
  });

export const PUT: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, putProviderCategoryBody);
    limit('bank_category', locals, request);
    const entityId = entityOf(params);
    if (!entityId) return refuse(404, 'not_found');
    try {
      const mapped = await withSession(handle, (tx) => setBankCategory(tx, entityId, body));
      log.info(mapped === null ? 'provider_category.cleared' : 'provider_category.mapped', { outcome: 'ok', entity_id: entityId });
      return reply(200, providerCategoryMapped.parse(mapped ?? {}));
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      if (e instanceof BankCategoryRefused) return refuse(404, 'not_found');
      if (e instanceof BankCategoryStale) return refuse(409, 'stale');
      if (e instanceof BankCategoryBadAccount) return refuse(422, 'bad_account');
      throw e;
    }
  });
