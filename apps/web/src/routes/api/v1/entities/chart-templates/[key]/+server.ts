// Preview of a built-in template (POLY-209 ruling §2): base with the template's group names, and its rows, flat in number order. System data:
// the same answer for every signed-in caller; a key that is not one of the four is 404 not_found.
import { withEntityRead } from '@poly/db';
import { templateRows } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../lib/api/respond.ts';
import { chartPreview, chartTemplateParams } from '../../../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) =>
  withHandle(locals, async (handle) => {
    const parsed = chartTemplateParams.safeParse({ key: params.key });
    if (!parsed.success) return refuse(404, 'not_found');
    return reply(200, chartPreview.parse(await withEntityRead(handle, (tx) => templateRows(tx, parsed.data.key))));
  });
