// The entity's import schedule (POLY-204 ruling §3): read and chosen by a manager or owner. Below manager, a stranger and an unknown entity
// answer one 404 `not_found`, before the body is read. The order is the limit (PUT only), then standing, then the body.
import { createLogger } from '@poly/config/log';
import { withEntityRead, withSession } from '@poly/db';
import { readImportSchedule, ScheduleNotFound, writeImportSchedule } from '@poly/import';
import { readBody, refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { entityParams, importScheduleAnswer, importScheduleBody, importScheduleView } from '../../../../../../lib/api/schemas.ts';
import { limit } from '../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

const entityOf = (params: { id?: string }): string | null => {
  const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
  return parsed.success ? parsed.data.id : null;
};

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const entityId = entityOf(params);
    if (!entityId) return refuse(404, 'not_found');
    const view = await withEntityRead(handle, (tx) => readImportSchedule(tx, entityId));
    if (!view) return refuse(404, 'not_found');
    return reply(200, importScheduleView.parse(view));
  });

export const PUT: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    limit('schedule', locals, request);
    const entityId = entityOf(params);
    if (!entityId) return refuse(404, 'not_found');
    const standing = await withEntityRead(handle, (tx) => readImportSchedule(tx, entityId));
    if (!standing) return refuse(404, 'not_found');
    const body = await readBody(request, importScheduleBody);
    try {
      const saved = await withSession(handle, (tx) => writeImportSchedule(tx, entityId, body.schedule));
      log.info('import_schedule.changed', { outcome: 'ok', entity_id: entityId });
      return reply(200, importScheduleAnswer.parse({ schedule: saved.schedule }));
    } catch (e) {
      if (e instanceof ScheduleNotFound) return refuse(404, 'not_found');
      throw e;
    }
  });
