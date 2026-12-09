// Re-check an export (POLY-110 ruling R7; seceng S19-S21): the body is the file's header line and nothing else of the file. Only the entity id and
// the head are used; the answer holds nothing from the file, and `entity.name` is dropped by the schema. The order is the body (capped at 4 KiB),
// the rate limit, then the database, whose own check (lock, then owner role, no step-up) decides who may ask.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { recheckExport } from '@poly/ledger';
import { asHttpError } from '../../../../../../../lib/api/export-stream.ts';
import { readCappedBody, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { entityParams, recheckBody } from '../../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });
const MAX_BODY = 4096;

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const ids = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const entityId = ids.data.id;
    const header = await readCappedBody(request, recheckBody, MAX_BODY);
    limit('export_recheck', locals, request);
    const started = Date.now();
    try {
      const answer = await withSession(handle, (tx) => recheckExport(tx, entityId, header));
      log.info('export.rechecked', { entity_id: entityId, outcome: 'ok', latency_ms: Date.now() - started });
      return reply(200, answer);
    } catch (e) {
      throw asHttpError(e);
    }
  });
