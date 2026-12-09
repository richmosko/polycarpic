// The unlink's revoke (POLY-194 ruling §2). Each run reads the connections whose grant was narrowed to this job, and for every target builds the
// two openers (K6) as the import poll does: the grant opener stays in this module, the credential opener goes to `revokeConnection`. The job
// enters on the narrowed grant, asks the provider to revoke, and finishes the unlink in the same transaction. A target that fails stays
// `unlinking` and is tried again on the next tick.
import type { Fields } from '@poly/config/log';
import { withSystem } from '@poly/db';
import { readSchedule, type ScheduleRow } from '@poly/db/schedule';
import { revokeConnection } from '@poly/import';
import { createOpener } from '@poly/secrets/open';
import type { JobLog } from './schedule.ts';

export const CONNECTION_REVOKE_EVERY_MS = 60_000;

async function revokeOne(row: ScheduleRow): Promise<void> {
  const grantOpener = await createOpener({ purpose: 'job_grant', connection_id: row.connectionId, entity_id: row.entityId, provider: row.provider });
  const credentialOpener = await createOpener({ purpose: 'credential', connection_id: row.connectionId, entity_id: row.entityId, provider: row.provider });
  const target = { entityId: row.entityId, connectionId: row.connectionId };
  await grantOpener.use(row.grant, (grant) => withSystem('connection_revoke', target, grant, (tx) => revokeConnection(tx, credentialOpener, target)));
}

export async function connectionRevoke(log: JobLog): Promise<Fields> {
  const targets = await readSchedule('connection_revoke');
  let revoked = 0;
  let failed = 0;
  for (const row of targets) {
    try {
      await revokeOne(row);
      revoked++;
    } catch (e) {
      failed++;
      log.error('connection_revoke.target', { job: 'connection_revoke', entity_id: row.entityId, connection_id: row.connectionId, err: e });
    }
  }
  return { targets: targets.length, revoked, failed };
}
