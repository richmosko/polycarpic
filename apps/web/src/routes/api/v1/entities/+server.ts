// The caller's entities (POLY-129 R3): a thin wrapper over the commands; the database decides every refusal.
import { createMyEntity, listMyEntities } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { readBody, reply, withHandle } from '../../../../lib/api/respond.ts';
import { createEntityBody } from '../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const GET: RequestHandler = ({ locals }) => withHandle(locals, async (handle) => reply(200, await listMyEntities(handle)));

export const POST: RequestHandler = ({ locals, request }) =>
  withHandle(locals, async (handle) => {
    const { name, type, taxClassification } = await readBody(request, createEntityBody);
    const made = await createMyEntity(handle, { name, type, tax: taxClassification });
    log.info('entity.created', { outcome: 'ok', entity_id: made.id });
    return reply(201, made);
  });
