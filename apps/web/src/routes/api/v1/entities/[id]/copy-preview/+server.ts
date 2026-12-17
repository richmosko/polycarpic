// Copy Preview (POLY-209 ruling §2): the chart a copy of this entity gives, its system rows and the rows the copy takes. Only a source the caller
// may copy answers; any other id (unknown, purged, a viewer's or a non-member's) is the copy's one refusal, 404 copy_source.
import { withEntityRead } from '@poly/db';
import { copyPreview, LedgerInputError } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { chartPreview, entityParams } from '../../../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const parsed = entityParams.safeParse({ id: (params.id ?? '').toLowerCase() });
    if (!parsed.success) return refuse(404, 'copy_source');
    try {
      return reply(200, chartPreview.parse(await withEntityRead(handle, (tx) => copyPreview(tx, parsed.data.id))));
    } catch (e) {
      if (e instanceof LedgerInputError && e.code === 'copy_source') return refuse(404, 'copy_source');
      throw e;
    }
  });
