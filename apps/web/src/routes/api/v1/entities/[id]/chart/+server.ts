// The entity's chart (POLY-65 Addendum 7): every account flat in number order, the tax-tag list and whether the caller may edit. A non-member,
// a malformed id and an unknown entity are one answer, 404 `not_found` (S38). POLY-206: each account's balance and total, and the computed equity lines.
import { withEntityRead } from '@poly/db';
import { chartTree, LedgerRefused } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { chartTree as chartTreeBody, entityParams } from '../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    // POLY-206 G10: the chart's cost now grows with the journal.
    limit('ledger_read', locals, request);
    const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!parsed.success) return refuse(404, 'not_found');
    try {
      const tree = await withEntityRead(handle, (tx) => chartTree(tx, parsed.data.id));
      return reply(200, chartTreeBody.parse(tree));
    } catch (e) {
      if (e instanceof LedgerRefused) return refuse(404, 'not_found');
      throw e;
    }
  });
