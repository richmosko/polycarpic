// An account's register (POLY-206 inventory §3.2; seceng G1–G11): viewer and up. Rate limit, then the ids (malformed is the one 404), then the
// read, which gates on the entity before it checks `page` and `size`. A successful read logs nothing.
import { withEntityRead } from '@poly/db';
import { accountRegister } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../../../lib/api/respond.ts';
import { accountRegister as accountRegisterBody, ledgerAccountParams } from '../../../../../../../../lib/api/schemas.ts';
import { answerLedgerRead, q } from '../../../../../../../../lib/server/ledger-read.ts';
import { limit } from '../../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, request, url }) =>
  withHandle(locals, async (handle) => {
    limit('ledger_read', locals, request);
    const ids = ledgerAccountParams.safeParse({ id: (params.id ?? '').toLowerCase(), accountId: (params.accountId ?? '').toLowerCase() });
    if (!ids.success) return refuse(404, 'not_found');
    try {
      const register = await withEntityRead(handle, (tx) => accountRegister(tx, ids.data.id, ids.data.accountId, { page: q(url, 'page'), size: q(url, 'size') }));
      return reply(200, accountRegisterBody.parse(register));
    } catch (e) {
      return answerLedgerRead(e);
    }
  });
