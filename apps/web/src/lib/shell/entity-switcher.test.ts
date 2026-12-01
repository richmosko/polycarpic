// POLY-129 R4: the switcher names the entity in the address, else the user's own Person (first), and opens a dashboard.
import { describe, expect, it } from 'vitest';
import { currentEntity, entityHref, entityLabel, initialOf } from './entity-switcher';

const list = [{ id: 'own' }, { id: 'trust' }];
const at = (q: string) => new URL(`http://x/dashboard${q}`);

describe('entity switcher', () => {
  it('names the entity in the address', () => expect(currentEntity(list, at('?entity=trust'))).toBe('trust'));
  it('falls back to the first for no entity, or one that is not the users  [red if: a foreign id is named]', () => {
    expect(currentEntity(list, at(''))).toBe('own');
    expect(currentEntity(list, at('?entity=other'))).toBe('own');
    expect(currentEntity([], at(''))).toBeNull();
  });
  it('opens the dashboard of the chosen entity, encoded', () => expect(entityHref('a&b')).toBe('/dashboard?entity=a%26b'));
  it('marks your own Person, and no other entity  [red if: a created Person is marked, or yours is not]', () => {
    expect(entityLabel({ name: 'Mosko', ownPerson: true })).toBe('Mosko (Person)');
    expect(entityLabel({ name: 'Mosko', ownPerson: false })).toBe('Mosko');
  });
  it('takes a whole first character', () => {
    expect(initialOf(' family')).toBe('F');
    expect(initialOf('😀 x')).toBe('😀');
    expect(initialOf('')).toBe('?');
  });
});
