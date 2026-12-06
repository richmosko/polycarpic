// Link the fake source (POLY-64 ruling §6; K21 to K24; RC10, RC12, RC13). The order is the body (400), the limit (429), the step-up (403), the
// database (404), then the key (503). One transaction: no refusal leaves a row. The answer carries no user, grant, hash or sealed field.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { LinkUnavailable, linkFake, StepUpRequired } from '@poly/import';
import { readBody, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams, linkBody } from '../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import { recipientState } from '../../../../../../lib/server/recipient.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

const sqlstate = (e: unknown): string | undefined => (e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code;

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    await readBody(request, linkBody);
    limit('link', locals, request);
    const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    const key = recipientState();
    try {
      const linked = await withSession(handle, async (tx) => {
        // The step-up is the transaction's first statement and names nothing of the entity, so a non-member sees the same 403 either way.
        // linkFake inserts under RLS (a viewer or unknown entity is 42501), and only then looks at the key.
        if (!parsed.success) {
          await linkFake(tx, { entityId: '00000000-0000-0000-0000-000000000000' }, null);
          throw new HttpError(404, 'not_found');
        }
        return linkFake(tx, { entityId: parsed.data.id }, key.state === 'ok' ? key.recipient : null);
      });
      log.info('connection.linked', { outcome: 'ok', entity_id: parsed.success ? parsed.data.id : null });
      return reply(201, linked);
    } catch (e) {
      if (e instanceof StepUpRequired) throw new HttpError(403, 'step_up_required');
      if (e instanceof LinkUnavailable) throw new HttpError(503, 'link_unavailable');
      // A viewer, a non-member or an unknown entity: the database refused the insert (42501), and the foreign key refuses a missing one (23503).
      const code = sqlstate(e);
      if (code === '42501' || code === '23503') throw new HttpError(404, 'not_found');
      throw e;
    }
  });
