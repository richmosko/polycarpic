// The caller's entities (POLY-129 R3): a thin wrapper over the commands; the database decides every refusal.
// POLY-209 §2: the new entity's chart is a named template, a copy of another entity's chart, or the type's template.
import { createMyEntity, entityRefusals, listMyEntities } from '@poly/auth/web';
import { createLogger } from '@poly/config/log';
import { withSession } from '@poly/db';
import { copyChart, LedgerInputError } from '@poly/ledger';
import { readBody, refuse, reply, withHandle } from '../../../../lib/api/respond.ts';
import { createEntityBody } from '../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';

const log = createLogger({ service: 'web' });

export const GET: RequestHandler = ({ locals }) => withHandle(locals, async (handle) => reply(200, await listMyEntities(handle)));

export const POST: RequestHandler = ({ locals, request }) =>
  withHandle(locals, async (handle) => {
    const body = await readBody(request, createEntityBody);
    const { name, type, taxClassification: tax } = body;
    if (body.copyFrom !== undefined) {
      const copyFrom = body.copyFrom;
      try {
        const made = await entityRefusals(withSession(handle, (tx) => copyChart(tx, { name, type, tax, copyFrom })));
        // W6: the counts and the new id; never a source account's name.
        log.info('entity.created', { outcome: 'ok', entity_id: made.id, count: made.categories + made.others });
        return reply(201, { id: made.id, categories: made.categories, others: made.others });
      } catch (e) {
        if (e instanceof LedgerInputError) {
          // One answer for a source the caller may not copy, whatever the reason (T4, W5).
          if (e.code === 'copy_source') return refuse(404, 'copy_source');
          if (e.code === 'copy_too_large') return reply(422, { code: 'copy_too_large', cap: e.cap });
          if (e.code === 'copy_row' && e.row) return reply(422, { code: 'copy_row', number: e.row.number, name: e.row.name, reason: e.row.reason });
        }
        throw e;
      }
    }
    const made = await createMyEntity(handle, { name, type, tax, ...(body.chartTemplate !== undefined ? { chart: { template: body.chartTemplate } } : {}) });
    log.info('entity.created', { outcome: 'ok', entity_id: made.id });
    return reply(201, made);
  });
