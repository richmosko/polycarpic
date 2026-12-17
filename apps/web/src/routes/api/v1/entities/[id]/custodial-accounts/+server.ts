// An entity's custodial accounts (POLY-108 ruling §4): the list for any member, and the create command for a manager or owner. There is
// no create control on any page this loop; the command is the API alone. A refusal is `not_found` and nothing more, and it logs nothing.
import { createLogger } from '@poly/config/log';
import { withEntityRead, withSession } from '@poly/db';
import { createCustodialAccount, custodialSummary, LedgerRefused } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { createCustodialBody, custodialAccount, entityParams } from '../../../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';
import { isBusy } from '../../../../../../lib/server/busy.ts';

const log = createLogger({ service: 'web' });

/** An id that is not a uuid names nothing: the same 404 as an entity the caller cannot see. */
const entityOf = (params: { id?: string }): string | null => {
  const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
  return parsed.success ? parsed.data.id : null;
};

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const entityId = entityOf(params);
    if (!entityId) return refuse(404, 'not_found');
    const asOf = new Date().toISOString().slice(0, 10);
    const items = await withEntityRead(handle, (tx) => custodialSummary(tx, entityId, asOf));
    // RLS filters: a non-member's list is empty, the same answer as an empty entity.
    return reply(
      200,
      items.map((i) => custodialAccount.parse({ id: i.id, name: i.name, institution: i.institution, accountType: i.accountType, numberLast4: i.numberLast4, book: i.book, cash: i.cash, market: i.market, unrealized: i.unrealized })),
    );
  });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, createCustodialBody);
    const entityId = entityOf(params);
    if (!entityId) return refuse(404, 'not_found');
    try {
      const made = await withSession(handle, (tx) =>
        createCustodialAccount(tx, {
          entityId,
          name: body.name,
          institution: body.institution,
          accountType: body.accountType,
          ...(body.numberLast4 === undefined ? {} : { numberLast4: body.numberLast4.toUpperCase() }),
        }),
      );
      log.info('custodial.created', { outcome: 'ok', entity_id: entityId });
      return reply(201, { id: made.id });
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      // A viewer, a non-member or an unknown entity: the database refused it (42501) and the ledger names it not_found.
      if (e instanceof LedgerRefused) return refuse(404, 'not_found');
      throw e;
    }
  });
