// The top bar's entity switcher (DESIGN 5.17, #switcher): what it calls an entity. Which one is current: shell-data.ts.

/**
 * What the screens call an entity. Your own Person is stored under your plain name, so it is marked here: in the switcher it would
 * otherwise read as the account, or as another Person with the same name. A Person you created keeps its name.
 */
export const entityLabel = (entity: { name: string; ownPerson: boolean }): string => (entity.ownPerson ? `${entity.name} (Person)` : entity.name);

/** The entity's name for running text: the switcher's own-Person mark is for telling two apart in a list, not for a sentence. */
export const plainName = (label: string): string => label.replace(/ \(Person\)$/, '');

export const initialOf = (name: string): string => (Array.from(name.trim())[0] ?? '?').toUpperCase();
