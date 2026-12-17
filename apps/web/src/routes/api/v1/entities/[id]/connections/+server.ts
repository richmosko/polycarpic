// The connections of an entity (POLY-194 ruling §4): the GET is the page's one read, and the POST links a provider from the registry
// (POLY-64 ruling §6; K21 to K24; RC10, RC12, RC13). The POST's order (POLY-205 §6.1) is the body (400, and in production a fake-family id is 400
// too), the limit (429), the key (503), the step-up (403), the database (404). One transaction: no refusal leaves a row. No answer carries a
// user, grant, hash, sealed or key field; the GET's `linkOn` is the one bit the key gives, and the reason goes to the log.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withEntityRead, withSession } from '@poly/db';
import { connectionsPage, isFakeProvider, type KeyState, LinkRefused, LinkUnavailable, linkFake, StepUpRequired } from '@poly/import';
import { readBody, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams, linkBody } from '../../../../../../lib/api/schemas.ts';
import { appEnv, isProduction } from '../../../../../../lib/server/link-mode.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import { recipientState } from '../../../../../../lib/server/recipient.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

// §6.4: one warn line when the state this process sees changes to anything but ok. State and key_id only, never bytes.
let lastState: string = 'ok';
function noteKeyState(state: KeyState | 'unset' | 'invalid', keyId?: string): void {
  if (state !== lastState && state !== 'ok') log.warn('link.key_state', { state, ...(keyId ? { key_id: keyId } : {}) });
  lastState = state;
}

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!parsed.success) throw new HttpError(404, 'not_found');
    const key = recipientState();
    if (key.state !== 'ok') noteKeyState(key.state);
    const page = await withEntityRead(handle, (tx) =>
      connectionsPage(tx, parsed.data.id, appEnv(), key.state === 'ok' ? key.recipient : null, (s) => noteKeyState(s, key.state === 'ok' ? key.recipient.key_id : undefined)),
    );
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
    // §6.1: the key before the step-up, for every signed-in caller; the answer is one bit and names nothing of the entity.
    const key = recipientState();
    if (key.state !== 'ok') {
      noteKeyState(key.state);
      throw new HttpError(503, 'link_unavailable');
    }
    try {
      const linked = await withSession(handle, async (tx) => {
        // linkFake checks the published key as the transaction's first statement, then the step-up, then inserts under RLS (a viewer or
        // unknown entity is 42501). A valid key with an invalid id still gives 403, then 404.
        if (!parsed.success) {
          await linkFake(tx, { entityId: '00000000-0000-0000-0000-000000000000' }, key.recipient, provider);
          throw new HttpError(404, 'not_found');
        }
        return linkFake(tx, { entityId: parsed.data.id }, key.recipient, provider);
      });
      log.info('connection.linked', { outcome: 'ok', entity_id: parsed.success ? parsed.data.id : null });
      return reply(201, linked);
    } catch (e) {
      if (e instanceof StepUpRequired) throw new HttpError(403, 'step_up_required');
      if (e instanceof LinkUnavailable) {
        if (e.reason !== undefined) noteKeyState(e.reason, key.recipient.key_id);
        throw new HttpError(503, 'link_unavailable');
      }
      // A viewer, a non-member or an unknown entity: linkFake names the refusal of its own insert. Anything else is a logged 500.
      if (e instanceof LinkRefused) throw new HttpError(404, 'not_found');
      throw e;
    }
  });
