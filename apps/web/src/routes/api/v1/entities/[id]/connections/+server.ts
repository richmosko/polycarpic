// The connections of an entity (POLY-194 ruling §4): the GET is the page's one read, and the POST links a provider from the registry
// (POLY-64 ruling §6; K21 to K24; RC10, RC12, RC13). The POST's order is the body (400, and in production a fake-family id is 400 too), the limit
// (429), the step-up (403), the database (404), then the key (503). One transaction: no refusal leaves a row. No answer carries a user, grant,
// hash or sealed field.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { connectionsPage, isFakeProvider, LinkRefused, LinkUnavailable, linkFake, StepUpRequired } from '@poly/import';
import { readBody, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams, linkBody } from '../../../../../../lib/api/schemas.ts';
import { appEnv, isProduction } from '../../../../../../lib/server/link-mode.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import { recipientState } from '../../../../../../lib/server/recipient.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!parsed.success) throw new HttpError(404, 'not_found');
    const page = await withSession(handle, (tx) => connectionsPage(tx, parsed.data.id, appEnv()));
    if (page === null) throw new HttpError(404, 'not_found');
    return reply(200, page);
  });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const { provider } = await readBody(request, linkBody);
    // N11: the fake family is not linkable in production; the answer is the one an unknown provider gets.
    if (isFakeProvider(provider) && isProduction()) throw new HttpError(400, 'invalid');
    limit('link', locals, request);
    const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    const key = recipientState();
    try {
      const linked = await withSession(handle, async (tx) => {
        // The step-up is the transaction's first statement and names nothing of the entity, so a non-member sees the same 403 either way.
        // linkFake inserts under RLS (a viewer or unknown entity is 42501), and only then looks at the key.
        if (!parsed.success) {
          await linkFake(tx, { entityId: '00000000-0000-0000-0000-000000000000' }, null, provider);
          throw new HttpError(404, 'not_found');
        }
        return linkFake(tx, { entityId: parsed.data.id }, key.state === 'ok' ? key.recipient : null, provider);
      });
      log.info('connection.linked', { outcome: 'ok', entity_id: parsed.success ? parsed.data.id : null });
      return reply(201, linked);
    } catch (e) {
      if (e instanceof StepUpRequired) throw new HttpError(403, 'step_up_required');
      if (e instanceof LinkUnavailable) throw new HttpError(503, 'link_unavailable');
      // A viewer, a non-member or an unknown entity: linkFake names the refusal of its own insert. Anything else is a logged 500.
      if (e instanceof LinkRefused) throw new HttpError(404, 'not_found');
      throw e;
    }
  });
