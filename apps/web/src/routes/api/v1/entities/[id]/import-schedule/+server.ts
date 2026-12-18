// The entity's import schedule (POLY-204 ruling §3, D11, SC12): read by any member, chosen by a manager or owner. A non-member, a locked seat
// and an unknown entity answer one 404 `not_found`; so does a viewer's PUT, before the body is read. PUT's order: the limit, standing, the body.
import { createLogger } from '@poly/config/log';
import { withEntityRead, withSession } from '@poly/db';
import { canChangeImportSchedule, readImportSchedule, ScheduleNotFound, writeImportSchedule } from '@poly/import';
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
    // POLY-244: a write handler never opens the read settings; the standing check is its own session transaction.
    if (!(await withSession(handle, (tx) => canChangeImportSchedule(tx, entityId)))) return refuse(404, 'not_found');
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
