// The one place that decides the current entity, the avatar cluster and the entity carrier (POLY-133 R1). Pure: no I/O.
import type { EntityMember, Role } from '@poly/auth/web';
import { initialOf } from './entity-switcher';

export const ENTITY_HINT = 'poly-entity';

export type SwitcherEntry = { id: string; name: string; type: string | null; role: Role };
export type Cluster = { initials: string[]; count: number };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The per-device hint, only when it is well formed and one of the user's own entities; the returned id comes from the list. */
export function readEntityHint(raw: string | undefined, entities: readonly { id: string }[]): string | null {
  if (raw === undefined || raw.length > 64 || !ID.test(raw)) return null;
  return entities.find((e) => e.id === raw)?.id ?? null;
}

/** The asked id, else the hint, else the first entity (own Person); never a string that is not a list entry's id. */
export function resolveEntity(entities: readonly { id: string }[], asked: string | null, hint: string | null): string | null {
  const pick = (id: string | null) => (id === null ? undefined : entities.find((e) => e.id === id)?.id);
  return pick(asked) ?? pick(hint) ?? entities[0]?.id ?? null;
}

/** Up to three initials of the entity's members, own first, and the member count. Nothing else leaves (S14). */
export function clusterOf(members: readonly EntityMember[], entity: string | null): Cluster | null {
  if (entity === null) return null;
  const rows = members.filter((m) => m.entityId === entity);
  const ordered = [...rows.filter((m) => m.me), ...rows.filter((m) => !m.me)];
  return { initials: ordered.slice(0, 3).map((m) => initialOf(m.name)), count: rows.length };
}

/** The path with the chosen entity in its address; a path that could leave the origin becomes /dashboard (S10, S16). */
export function withEntity(path: string, entity: string | null): string {
  if (entity === null) return path;
  const safe = /^\/(?![/\\])/.test(path) ? path : '/dashboard';
  return `${safe}?${new URLSearchParams({ entity })}`;
}
