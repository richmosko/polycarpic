// Rename a category (POLY-65 ruling §8, Addendum 1). Only an account with a tax tag and no system key is one; any other account is `bad_parent`.
// A viewer, a non-member and an unknown entity or account answer `not_found` (S22).
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { LedgerInputError, LedgerRefused, renameCategory } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { categoryParams, renameCategoryBody } from '../../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const PATCH: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, renameCategoryBody);
    limit('category', locals, request);
    const ids = categoryParams.safeParse({ id: (params.id ?? '').toLowerCase(), accountId: (params.accountId ?? '').toLowerCase() });
    if (!ids.success) return refuse(404, 'not_found');
    try {
      await withSession(handle, (tx) => renameCategory(tx, ids.data.id, ids.data.accountId, body.name));
      log.info('category.renamed', { outcome: 'ok', entity_id: ids.data.id });
      return reply(200, { id: ids.data.accountId });
    } catch (e) {
      if (e instanceof LedgerRefused) return refuse(404, 'not_found');
      if (e instanceof LedgerInputError) {
        if (e.code === 'bad_parent' || e.code === 'bad_name') return refuse(422, e.code);
        if (e.code === 'duplicate') return refuse(409, 'duplicate');
        if (e.code === 'bad_id') return refuse(404, 'not_found');
      }
      throw e;
    }
  });
