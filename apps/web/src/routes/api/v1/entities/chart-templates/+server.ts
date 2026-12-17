// The chart chooser's data (POLY-209 ruling §2 reads): the four built-in templates with their counts and the types each preselects for, and the
// entities whose chart the caller may copy (manager or owner, not purged). Read in the caller's session, under its row-level security.
import { withEntityRead } from '@poly/db';
import { chartTemplates, copySources } from '@poly/ledger';
import { reply, withHandle } from '../../../../../lib/api/respond.ts';
import { chartChoices } from '../../../../../lib/api/schemas.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) =>
  withHandle(locals, async (handle) =>
    reply(200, chartChoices.parse(await withEntityRead(handle, async (tx) => ({ templates: await chartTemplates(tx), sources: await copySources(tx) })))),
  );
