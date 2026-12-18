// The per-entity import schedule (POLY-204 ruling §3). Shared by web (the Settings and Connections loads, the PUT) and the worker (the due
// read). An entity with no row runs on the default; the table holds choices only. Reads and writes run under the caller's session: any member
// reads (D11), a non-member gets `null`; only a manager or owner writes (G4, SC3), anyone else gets ScheduleNotFound and nothing is written.
import { sql, type Tx } from '@poly/db';

export const IMPORT_SCHEDULES = ['6h', '12h', 'daily', 'off'] as const;
export type ImportSchedule = (typeof IMPORT_SCHEDULES)[number];
export const DEFAULT_IMPORT_SCHEDULE: ImportSchedule = '6h';
/** SC5: the most runs a schedule makes in a day. User-caused runs (Sync now, a first import) stop at `perDay - SYNC_RESERVE_PER_DAY`. */
export const SYNC_RESERVE_PER_DAY = 4;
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

/** The entity's schedule for any member (D11); null for a non-member, a locked seat or an unknown entity (the route answers 404). */
export async function readImportSchedule(tx: Tx, entityId: string): Promise<ImportScheduleView | null> {
  const r = (
    await tx.execute(sql`SELECT app.has_role(${entityId}::uuid, 'viewer') AS ok,
        (SELECT s.schedule FROM public.entity_import_settings s WHERE s.entity_id = ${entityId}::uuid) AS schedule`)
  ).rows[0] as Row | undefined;
  if (r?.ok !== true) return null;
  const saved = r.schedule as string | null;
  if (saved === null) return { schedule: DEFAULT_IMPORT_SCHEDULE, isDefault: true };
  if (!isImportSchedule(saved)) throw new Error('readImportSchedule: a stored schedule outside the set');
  return { schedule: saved, isDefault: false };
}

/** Whether the caller may change the entity's schedule (manager or owner): the page's `canSchedule`. */
export async function canChangeImportSchedule(tx: Tx, entityId: string): Promise<boolean> {
  const r = (await tx.execute(sql`SELECT app.has_role(${entityId}::uuid, 'manager') AS ok`)).rows[0] as Row | undefined;
  return r?.ok === true;
}

/** Saves the entity's choice (insert or replace). Below manager: ScheduleNotFound. SC9: exactly one written row, or ScheduleNotFound. */
export async function writeImportSchedule(tx: Tx, entityId: string, schedule: ImportSchedule): Promise<ImportScheduleView> {
  if (!(await canChangeImportSchedule(tx, entityId))) throw new ScheduleNotFound();
  const written = (
    await tx.execute(sql`INSERT INTO public.entity_import_settings (entity_id, schedule) VALUES (${entityId}::uuid, ${schedule})
      ON CONFLICT (entity_id) DO UPDATE SET schedule = EXCLUDED.schedule RETURNING schedule`)
  ).rows as Row[];
  if (written.length !== 1) throw new ScheduleNotFound();
  return { schedule, isDefault: false };
}
