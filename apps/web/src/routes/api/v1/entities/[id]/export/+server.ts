// Export an entity's books (POLY-110 ruling R6; seceng S1-S30): POST only, no body. The database checks the lock, the step-up and the owner role, in
// that order, and one answer covers a viewer, a manager, a non-member and an unknown id. The response is the file, built in memory first and sent
// chunked, with no Content-Length: its end comes only after the receipt is committed.
import { HttpError } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { startExport } from '../../../../../../lib/api/export-stream.ts';
import { withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams } from '../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const POST: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    const ids = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!ids.success) throw new HttpError(404, 'not_found');
    const entityId = ids.data.id;
    limit('export', locals, request);
    const started = Date.now();
    try {
      return await startExport(handle, entityId, undefined, (outcome, rows) => log.info('export.finished', { entity_id: entityId, outcome, count: rows, latency_ms: Date.now() - started }),
        // err: the logger keeps the type and the SQLSTATE (from the error or its cause) and never the message (S30)
        (failure) => log.error('export.failed', { entity_id: entityId, outcome: 'error', err: failure }),
      );
    } catch (e) {
      if (e instanceof HttpError) log.info('export.refused', { entity_id: entityId, outcome: 'refused', status: e.status, latency_ms: Date.now() - started });
      throw e;
    }
  });
