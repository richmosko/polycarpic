// Map a provider account to a custodial account, or unmap it (POLY-64 ruling §6; K21, K22, K24). A manager's decision, with no step-up
// (SECURITY §4.2.1); the change writes its audit event from a trigger in the same transaction. A refusal is `not_found` and nothing more.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { mapAccount, ProviderAccountNotFound } from '@poly/import';
import { readBody, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { mapBody, providerAccountParams } from '../../../../../../../lib/api/schemas.ts';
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
        mapAccount(tx, ids.data.pa, { custodialAccountId: body.custodialAccountId, ...(body.tracked === undefined ? {} : { tracked: body.tracked }) }, ids.data.id),
      );
      log.info('provider_account.mapped', { outcome: 'ok', entity_id: ids.data.id });
      return reply(200, account);
    } catch (e) {
      // Not a manager, no such account, or another entity's custodial account (the composite FK, 23503): one answer for all three.
      const code = (e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code;
      if (e instanceof ProviderAccountNotFound || code === '42501' || code === '23503') throw new HttpError(404, 'not_found');
      throw e;
    }
  });
