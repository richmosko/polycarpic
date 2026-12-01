// The top bar's entity switcher (DESIGN 5.17, #switcher): which entity it names, and where choosing one goes.
export const entityHref = (id: string): string => `/dashboard?${new URLSearchParams({ entity: id })}`;

/** The entity in the address, when it is one of the user's; else the first of the list, which is their own Person. */
export function currentEntity(entities: readonly { id: string }[], url: { searchParams: { get(name: string): string | null } }): string | null {
  const asked = url.searchParams.get('entity');
  return entities.find((e) => e.id === asked)?.id ?? entities[0]?.id ?? null;
}

export const initialOf = (name: string): string => (Array.from(name.trim())[0] ?? '?').toUpperCase();
