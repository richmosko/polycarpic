// Remove the rule that filled a row (D52), if it is still the version shown. A manager's action with no step-up.
import { HttpError } from '@poly/auth/web';
import { withSession } from '@poly/db';
import { refusalOf, removeRule } from '@poly/posting';
import { answerRefusal } from '../../../../../../../lib/api/posting.ts';
import { refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { ruleParams, ruleVersion } from '../../../../../../../lib/api/schemas.ts';
import { isBusy } from '../../../../../../../lib/server/busy.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params, request, url }) =>
  withHandle(locals, async (handle) => {
    const version = ruleVersion.safeParse(url.searchParams.get('version'));
    if (!version.success) throw new HttpError(400, 'invalid');
    limit('rule_remove', locals, request);
    const ids = ruleParams.safeParse({ id: (params.id ?? '').toLowerCase(), ruleId: (params.ruleId ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    try {
      await withSession(handle, (tx) => removeRule(tx, ids.data.id, ids.data.ruleId, version.data));
      return reply(200, {});
    } catch (e) {
      // POLY-190 C6: a lock wait past lock_timeout, or a lost deadlock, on the entity's counter or write sequence.
      if (isBusy(e)) return refuse(409, 'busy');
      const refusal = refusalOf(e);
      if (!refusal) throw e;
      return answerRefusal(refusal);
    }
  });
