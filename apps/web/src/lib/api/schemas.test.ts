// POLY-129 R3: the request schemas. Titles end [red if: <mutation>].
import { CREATABLE_TYPES, TAX_BY_TYPE, TAX_CLASSIFICATIONS } from '@poly/tenancy';
import { describe, expect, it } from 'vitest';
import { createEntityBody, lowerMemberBody } from './schemas.ts';

const body = { name: 'Family Trust', type: 'trust', taxClassification: 'trust_grantor' };

describe('createEntityBody', () => {
  it('admits each creatable type with its own classifications and no other  [red if: one enum serves every type]', () => {
    for (const type of CREATABLE_TYPES) {
      for (const tax of TAX_CLASSIFICATIONS) {
        expect(createEntityBody.safeParse({ ...body, type, taxClassification: tax }).success, `${type} ${tax}`).toBe(TAX_BY_TYPE[type].includes(tax));
      }
    }
  });

  it('trims the name and holds it to 1 to 80 characters with no control character  [red if: the trim, a limit or the pattern is gone]', () => {
    expect(createEntityBody.parse({ ...body, name: '  Spaced  ' }).name).toBe('Spaced');
    expect(createEntityBody.safeParse({ ...body, name: 'x'.repeat(80) }).success).toBe(true);
    for (const name of ['', '   ', 'x'.repeat(81), 'a\nb', 'a\u0000b', 'a\u007fb', 'a\u009fb']) expect(createEntityBody.safeParse({ ...body, name }).success, JSON.stringify(name)).toBe(false);
  });

  it('is strict: self_user_id or any other key is refused  [red if: the object strips unknown keys]', () => {
    for (const extra of ['self_user_id', 'selfUserId', 'id']) expect(createEntityBody.safeParse({ ...body, [extra]: 'x' }).success, extra).toBe(false);
  });
});

describe('lowerMemberBody', () => {
  it('takes viewer or manager only, and no other key  [red if: owner is admitted, or the object is not strict]', () => {
    expect(lowerMemberBody.safeParse({ role: 'viewer' }).success).toBe(true);
    expect(lowerMemberBody.safeParse({ role: 'manager' }).success).toBe(true);
    for (const bad of [{ role: 'owner' }, { role: 'admin' }, {}, { role: 'viewer', userId: 'x' }, null]) expect(lowerMemberBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});
