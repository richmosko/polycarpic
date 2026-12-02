// POLY-129 R4, POLY-133 R1: the switcher's labels and initials (the resolver and the carrier moved to shell-data.ts).
import { describe, expect, it } from 'vitest';
import { entityLabel, initialOf } from './entity-switcher';

describe('entity switcher', () => {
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
