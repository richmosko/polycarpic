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

  it('refuses each of the nine bidirectional controls and keeps other non-ASCII text (seceng L1)  [red if: the pattern refuses Cc alone, or refuses letters of another script]', () => {
    const controls = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069];
    for (const c of controls) expect(createEntityBody.safeParse({ ...body, name: `Trust ${String.fromCodePoint(c)}tsurT` }).success, c.toString(16)).toBe(false);
    for (const name of ['Família Ñúñez', 'עמותה', 'صندوق العائلة', '家族信託', 'Trust – “Kim” 🏠']) expect(createEntityBody.safeParse({ ...body, name }).success, name).toBe(true);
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
