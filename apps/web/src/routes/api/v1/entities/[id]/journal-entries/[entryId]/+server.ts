// One journal entry for the General Ledger popover (POLY-206 inventory §3.4; seceng G1–G11, Q-S1): every leg with its tax treatment, the trail,
// and who posted it as the caller may see it (D54). Viewer and up. An unknown, foreign or malformed entry id is the one 404.
import { withEntityRead } from '@poly/db';
import { ledgerEntry } from '@poly/ledger';
import { refuse, reply, withHandle } from '../../../../../../../lib/api/respond.ts';
import { ledgerEntry as ledgerEntryBody, ledgerEntryParams } from '../../../../../../../lib/api/schemas.ts';
import { answerLedgerRead } from '../../../../../../../lib/server/ledger-read.ts';
import { limit } from '../../../../../../../lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params, request }) =>
  withHandle(locals, async (handle) => {
    limit('ledger_read', locals, request);
    const ids = ledgerEntryParams.safeParse({ id: (params.id ?? '').toLowerCase(), entryId: (params.entryId ?? '').toLowerCase() });
    if (!ids.success) return refuse(404, 'not_found');
    try {
      const entry = await withEntityRead(handle, (tx) => ledgerEntry(tx, ids.data.id, ids.data.entryId));
      return reply(200, ledgerEntryBody.parse(entry));
    } catch (e) {
      return answerLedgerRead(e);
    }
  });
