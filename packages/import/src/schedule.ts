// The per-entity import schedule (POLY-204 ruling §3). Shared by web (the Settings and Connections loads, the PUT) and the worker (the due
// read). An entity with no row runs on the default; the table holds choices only. Reads and writes run under the caller's session: the
// policies admit a manager or owner (G4), so a viewer or stranger gets `null` from the read and ScheduleNotFound from the write.
import { sql, type Tx } from '@poly/db';

export const IMPORT_SCHEDULES = ['6h', '12h', 'daily', 'off'] as const;
export type ImportSchedule = (typeof IMPORT_SCHEDULES)[number];
export const DEFAULT_IMPORT_SCHEDULE: ImportSchedule = '6h';
/** Seconds between scheduled runs; `off` has none. */
export const SCHEDULE_SECONDS: Readonly<Record<Exclude<ImportSchedule, 'off'>, number>> = { '6h': 21_600, '12h': 43_200, daily: 86_400 };

export const isImportSchedule = (v: unknown): v is ImportSchedule => typeof v === 'string' && (IMPORT_SCHEDULES as readonly string[]).includes(v);

export interface ImportScheduleView {
  schedule: ImportSchedule;
  /** True when the entity has no saved choice and runs on the default. */
  isDefault: boolean;
}

/** The caller is not a manager or owner of the entity, or there is none: one answer for every such case. */
export class ScheduleNotFound extends Error {
  constructor() {
    super('import schedule not found');
    this.name = 'ScheduleNotFound';
  }
}

type Row = Record<string, unknown>;

/** The entity's schedule as the caller may see it; null below manager (the route answers 404). */
export async function readImportSchedule(tx: Tx, entityId: string): Promise<ImportScheduleView | null> {
  const r = (
    await tx.execute(sql`SELECT app.has_role(${entityId}::uuid, 'manager') AS ok,
        (SELECT s.schedule FROM public.entity_import_settings s WHERE s.entity_id = ${entityId}::uuid) AS schedule`)
  ).rows[0] as Row | undefined;
  if (r?.ok !== true) return null;
  const saved = r.schedule as string | null;
  if (saved === null) return { schedule: DEFAULT_IMPORT_SCHEDULE, isDefault: true };
  if (!isImportSchedule(saved)) throw new Error('readImportSchedule: a stored schedule outside the set');
  return { schedule: saved, isDefault: false };
}

/** Saves the entity's choice (insert or replace). Below manager: ScheduleNotFound, nothing written. */
export async function writeImportSchedule(tx: Tx, entityId: string, schedule: ImportSchedule): Promise<ImportScheduleView> {
  const ok = (await tx.execute(sql`SELECT app.has_role(${entityId}::uuid, 'manager') AS ok`)).rows[0] as Row | undefined;
  if (ok?.ok !== true) throw new ScheduleNotFound();
  await tx.execute(sql`INSERT INTO public.entity_import_settings (entity_id, schedule) VALUES (${entityId}::uuid, ${schedule})
    ON CONFLICT (entity_id) DO UPDATE SET schedule = EXCLUDED.schedule, updated_at = now()`);
  return { schedule, isDefault: false };
}
