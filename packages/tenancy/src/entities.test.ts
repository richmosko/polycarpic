// POLY-129 R2: how the commands name the database's refusals, on a fake transaction. The SQL itself runs against a real database
// in tests/db/entities-api.test.ts. Titles end [red if: <mutation>].
import type { Tx } from '@poly/db';
import { describe, expect, it } from 'vitest';
import { CREATABLE_TYPES, createEntity, lowerMember, removeMember, TAX_BY_TYPE } from './entities.ts';
import { TAX_BY_KIND } from './index.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

/** Answers each statement in turn; an Error is thrown, wrapped as drizzle wraps a pg error. */
function fake(...steps: (Error | { rows?: unknown[]; rowCount?: number })[]): { tx: Tx; sent: () => number } {
  let n = 0;
  const tx = {
    execute: async () => {
      const step = steps[n++];
      if (step instanceof Error) throw new Error('Failed query', { cause: step });
      return { rows: [], rowCount: 0, ...step };
    },
  } as unknown as Tx;
  return { tx, sent: () => n };
}
const pg = (code: string, message: string) => Object.assign(new Error(message), { code });
const made = { name: 'T', type: 'trust', tax: 'trust_grantor' } as const;

describe('createEntity', () => {
  it('a taken name is name_taken before anything is written  [red if: the insert runs anyway]', async () => {
    const f = fake({ rows: [{}] });
    await expect(createEntity(f.tx, made)).rejects.toMatchObject({ code: 'name_taken' });
    expect(f.sent()).toBe(1);
  });

  it('names a refusal by SQLSTATE and message, and throws any other as it came  [red if: any 42501 is read as second_step_required]', async () => {
    await expect(createEntity(fake({}, pg('42501', 'second_step_required')).tx, made)).rejects.toMatchObject({ code: 'second_step_required' });
    await expect(createEntity(fake({}, pg('23514', 'tax classification x is not valid for this entity type')).tx, made)).rejects.toMatchObject({ code: 'invalid' });
    await expect(createEntity(fake({}, pg('42501', 'new row violates row-level security policy for table "entity"')).tx, made)).rejects.toThrow('Failed query');
  });

  it('throws unless exactly one row is read back  [red if: the first of several, or none, is answered]', async () => {
    await expect(createEntity(fake({}, {}, { rows: [] }).tx, made)).rejects.toThrow(/read back/);
    await expect(createEntity(fake({}, {}, { rows: [{ id: A }, { id: B }] }).tx, made)).rejects.toThrow(/read back/);
    await expect(createEntity(fake({}, {}, { rows: [{ id: A }] }).tx, made)).resolves.toEqual({ id: A });
  });

  it('offers only classifications the entity kinds admit  [red if: a type lists another kind’s classification]', () => {
    for (const type of CREATABLE_TYPES) {
      const kind = type === 'household' || type === 'holding' ? 'parent' : 'base';
      for (const tax of TAX_BY_TYPE[type]) expect(TAX_BY_KIND[kind], `${type} ${tax}`).toContain(tax);
    }
  });
});

describe('lowerMember and removeMember', () => {
  const writes = [(tx: Tx) => lowerMember(tx, { entity: A, user: B, role: 'viewer' }), (tx: Tx) => removeMember(tx, { entity: A, user: B })];

  it('names the gate, the founder rule and the last owner; any other refusal is thrown as it came  [red if: a rule matches on SQLSTATE alone]', async () => {
    const cases: [string, string, string][] = [
      ['42501', 'owners and invitations change through the governance path while an entity has several owners', 'multi_owner'],
      ['23514', 'the founding owner must hold owner', 'founder'],
      ['23514', 'an entity keeps at least one owner', 'last_owner'],
    ];
    for (const write of writes) {
      for (const [code, message, refusal] of cases) await expect(write(fake(pg(code, message)).tx), refusal).rejects.toMatchObject({ code: refusal });
      await expect(write(fake(pg('42501', 'entity not available')).tx)).rejects.toThrow('Failed query');
      await expect(write(fake(pg('23514', 'a user keeps owner on their own Person')).tx)).rejects.toThrow('Failed query');
    }
  });

  it('a refusal of the deferred founder rule is named too  [red if: SET CONSTRAINTS runs outside the mapping]', async () => {
    for (const write of writes) await expect(write(fake({ rowCount: 1 }, pg('23514', 'the founding owner must hold owner')).tx)).rejects.toMatchObject({ code: 'founder' });
  });

  it('no row written is not_found, and one row passes  [red if: an empty write succeeds]', async () => {
    for (const write of writes) {
      await expect(write(fake({ rowCount: 0 }, {}).tx)).rejects.toMatchObject({ code: 'not_found' });
      await expect(write(fake({ rowCount: 1 }, {}).tx)).resolves.toBeUndefined();
    }
  });

  it('S8: a malformed id is not_found, and no statement is sent  [red if: it reaches the ::uuid cast]', async () => {
    const f = fake();
    await expect(lowerMember(f.tx, { entity: 'nope', user: B, role: 'viewer' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(removeMember(f.tx, { entity: A, user: `${B}' OR true --` })).rejects.toMatchObject({ code: 'not_found' });
    expect(f.sent()).toBe(0);
  });
});
