// Map a provider account to a custodial account, or unmap it (POLY-64 ruling §6; K21, K22, K24; POLY-220 §5), or add a custodial account for it and map it (POLY-221 C1). A manager's decision. A map that opens a feed
// range, and an unmap or remap that ends one, needs a fresh step-up: the definer takes it (SECURITY §4.2.1). The change writes its audit event from a trigger in
// the same transaction. A refusal of standing is `not_found` and nothing more; the dates' refusals are the 409s and the 422 of the ruling.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { createAndMapProviderAccount, LedgerInputError, LedgerRefused, mapProviderAccount } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { mapBody, providerAccountParams } from '../../../../../../../lib/api/schemas.ts';
import { answerJournalRefusal } from '../../../../../../../lib/server/journal.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

/** The refusal codes the map line carries (log.schema.json `refusal`); a failure that is not one of them is a 500 and logs no map_refused line. */
const REFUSALS = new Set(['hand_entry_after', 'feed_open', 'already_linked', 'feed_overlap', 'import_posted', 'future_date', 'link_unavailable', 'step_up_required']);
function refusalOf(e: unknown): string | null {
  if (isBusy(e)) return 'busy';
  if (e instanceof LedgerRefused) return 'not_found';
  if (!(e instanceof LedgerInputError)) return null;
  // A missing or malformed feed start is answered 400 invalid, so it is logged as the code the caller reads.
  if (e.code === 'bad_date') return 'invalid';
  return REFUSALS.has(e.code) ? e.code : null;
}

export const PATCH: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, mapBody);
    limit('map', locals, request);
    const ids = providerAccountParams.safeParse({ id: (params.id ?? '').toLowerCase(), pa: (params.pa ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    try {
      const feed = body.feedStart === undefined ? {} : { feedStart: body.feedStart };
      // POLY-221 C1: a create body adds the custodial account and maps it in the one transaction; a replay of it keeps the account that stands.
      const done = await withSession(handle, async (tx) =>
        'create' in body
          ? createAndMapProviderAccount(tx, ids.data.id, ids.data.pa, {
              create: { name: body.create.name, institution: body.create.institution, accountType: body.create.accountType, ...(body.create.numberLast4 === undefined ? {} : { numberLast4: body.create.numberLast4.toUpperCase() }) },
              ...feed,
            })
          : { account: await mapProviderAccount(tx, ids.data.id, ids.data.pa, { custodialAccountId: body.custodialAccountId, ...feed }), created: false, mapped: true },
      );
      // seceng L3: the create path logs as POST custodial-accounts does; a replay that changed nothing logs no map line.
      if (done.created) log.info('custodial.created', { outcome: 'ok', entity_id: ids.data.id });
      if (done.mapped) log.info('provider_account.mapped', { outcome: 'ok', entity_id: ids.data.id });
      return reply(200, done.account);
    } catch (e) {
      // POLY-253: a refused map is its own line, with the entity and the refusal's code only: no name, mask, date, institution or type.
      const code = refusalOf(e);
      if (code !== null) log.info('provider_account.map_refused', { outcome: 'refused', entity_id: ids.data.id, refusal: code });
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      // Not a manager, no such account, or another entity's custodial account: one answer. Anything else is a logged 500, never not_found.
      if (e instanceof LedgerRefused) throw new HttpError(404, 'not_found');
      if (e instanceof LedgerInputError && e.code === 'step_up_required') throw new HttpError(403, 'step_up_required');
      // POLY-221 C1 (seceng L2): the account it stays linked to and its stored start, both a manager already reads.
      if (e instanceof LedgerInputError && e.code === 'already_linked') return reply(409, { code: e.code, custodialAccountId: e.custodialId, ...(e.feedStart === undefined ? {} : { feedStart: e.feedStart }) });
      const answer = await answerJournalRefusal(e, handle, ids.data.id);
      if (answer) return answer;
      throw e;
    }
  });
