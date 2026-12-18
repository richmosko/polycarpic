// Whether the import poll runs a connection on this tick (POLY-204 ruling R3, R4, §3, SC5, SC8). Pure: every fact comes from app.job_schedule
// (floored by the attempt log), the clock from the caller. The gap and the allowance bound every run; then an ask or a pending first import is
// due whatever the schedule, unless their share (perDay - SYNC_RESERVE_PER_DAY) is spent; then `off` runs nothing; then the interval, equal due.
import { SCHEDULE_SECONDS, SYNC_RESERVE_PER_DAY, type ImportSchedule, type SyncAllowance } from '@poly/import';

const DAY_MS = 86_400_000;

export interface DueSetting {
  schedule: ImportSchedule;
  /** A Sync now request no batch has answered yet (R1). */
  syncRequested: boolean;
  /** A tracked account whose first import (POLY-253 `first_import_from`) has not finished. */
  firstImportPending: boolean;
  /** `started_at` of the connection's `perDay`-th latest batch; null when it has fewer. */
  allowanceRunAt: Date | null;
  /** `started_at` of the connection's `(perDay - SYNC_RESERVE_PER_DAY)`-th latest batch; null when it has fewer. */
  reserveRunAt: Date | null;
  allowance: SyncAllowance;
}

export function isDue(setting: DueSetting, lastRunAt: Date | null, now: Date): boolean {
  const t = now.getTime();
  if (lastRunAt !== null && t - lastRunAt.getTime() < setting.allowance.minGapSeconds * 1000) return false;
  if (setting.allowanceRunAt !== null && t - setting.allowanceRunAt.getTime() < DAY_MS) return false;
  const reserveSpent = setting.allowance.perDay <= SYNC_RESERVE_PER_DAY || (setting.reserveRunAt !== null && t - setting.reserveRunAt.getTime() < DAY_MS);
  if ((setting.syncRequested || setting.firstImportPending) && !reserveSpent) return true;
  if (setting.schedule === 'off') return false;
  if (lastRunAt === null) return true;
  return t - lastRunAt.getTime() >= SCHEDULE_SECONDS[setting.schedule] * 1000;
}
