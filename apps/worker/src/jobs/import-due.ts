// Whether the import poll runs a connection on this tick (POLY-204 ruling R3, R4, §3). Pure: every fact comes from app.job_schedule, the
// clock from the caller. The allowance bounds every run (scheduled, asked, first import); then an ask or a pending first import is due
// whatever the schedule; then `off` runs nothing; then the schedule's interval, equal being due.
import { SCHEDULE_SECONDS, type ImportSchedule, type SyncAllowance } from '@poly/import';

const DAY_MS = 86_400_000;

export interface DueSetting {
  schedule: ImportSchedule;
  /** A Sync now request no batch has answered yet (R1). */
  syncRequested: boolean;
  /** A tracked account whose first import (POLY-253 `first_import_from`) has not finished. */
  firstImportPending: boolean;
  /** `started_at` of the connection's `perDay`-th latest batch; null when it has fewer. */
  allowanceRunAt: Date | null;
  allowance: SyncAllowance;
}

export function isDue(setting: DueSetting, lastRunAt: Date | null, now: Date): boolean {
  const t = now.getTime();
  if (lastRunAt !== null && t - lastRunAt.getTime() < setting.allowance.minGapSeconds * 1000) return false;
  if (setting.allowanceRunAt !== null && t - setting.allowanceRunAt.getTime() < DAY_MS) return false;
  if (setting.syncRequested || setting.firstImportPending) return true;
  if (setting.schedule === 'off') return false;
  if (lastRunAt === null) return true;
  return t - lastRunAt.getTime() >= SCHEDULE_SECONDS[setting.schedule] * 1000;
}
