// POLY-108e (ruling §4, seceng S2): the custodial request and response schemas. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { createCustodialBody, custodialAccount } from '../api/schemas.ts';

const body = { name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking' };
const item = {
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  name: 'Bank Y checking',
  institution: 'Bank Y',
  accountType: 'checking',
  numberLast4: '1234',
  book: '17634.7500',
  cash: '17634.7500',
  market: '17634.7500',
  unrealized: '0.0000',
};

describe('createCustodialBody', () => {
  it('admits the body with and without a mask  [red if: the mask became required or the shape is wider]', () => {
    expect(createCustodialBody.safeParse(body).success).toBe(true);
    expect(createCustodialBody.safeParse({ ...body, numberLast4: '1234' }).success).toBe(true);
  });
  it('admits each account type and no other  [red if: the enum is open or drops a type]', () => {
    for (const t of ['checking', 'savings', 'brokerage', 'crypto_wallet', 'credit_card', 'tax_authority']) expect(createCustodialBody.safeParse({ ...body, accountType: t }).success, t).toBe(true);
    for (const t of ['', 'Checking', 'mortgage', 'real_estate']) expect(createCustodialBody.safeParse({ ...body, accountType: t }).success, t).toBe(false);
  });
  it('holds the mask to exactly four letters or digits, both bounds  [red if: the length or the alphabet drifts]', () => {
    for (const n of ['1234', 'ab12', 'AB12', '000A']) expect(createCustodialBody.safeParse({ ...body, numberLast4: n }).success, n).toBe(true);
    for (const n of ['123', '12345', '12345678901234', '', '12 4', '12-4', '12é4']) expect(createCustodialBody.safeParse({ ...body, numberLast4: n }).success, n).toBe(false);
  });
  it('is strict: a full-number field or any other key is refused  [red if: the object strips unknown keys]', () => {
    for (const extra of ['accountNumber', 'number', 'numberMask', 'currency', 'id', 'entityId']) expect(createCustodialBody.safeParse({ ...body, [extra]: '1234' }).success, extra).toBe(false);
  });
  it('trims name and institution to 1 to 80 characters with no control or bidi character  [red if: a bound or the pattern is gone]', () => {
    expect(createCustodialBody.parse({ ...body, name: '  Joint  ' }).name).toBe('Joint');
    expect(createCustodialBody.safeParse({ ...body, name: 'x'.repeat(80), institution: 'y'.repeat(80) }).success).toBe(true);
    for (const v of ['', '   ', 'x'.repeat(81), 'a\nb', `a${String.fromCodePoint(0x202e)}b`, `a${String.fromCodePoint(0x2066)}b`]) {
      expect(createCustodialBody.safeParse({ ...body, name: v }).success, `name ${JSON.stringify(v)}`).toBe(false);
      expect(createCustodialBody.safeParse({ ...body, institution: v }).success, `institution ${JSON.stringify(v)}`).toBe(false);
    }
  });
  it('lets digits stand in a name (Principal P1 A)  [red if: a digit-run rule was added]', () => {
    expect(createCustodialBody.safeParse({ ...body, name: 'Account 12345678901234' }).success).toBe(true);
  });
});

describe('custodialAccount', () => {
  it('admits the item and nulls on cash, market and unrealized  [red if: a figure cannot be null]', () => {
    expect(custodialAccount.safeParse(item).success).toBe(true);
    expect(custodialAccount.safeParse({ ...item, numberLast4: null, cash: null, market: null, unrealized: null }).success).toBe(true);
  });
  it('is strict: exactly the nine keys, and no created-at or mask beyond four  [red if: another key or a longer mask passes]', () => {
    expect(Object.keys(custodialAccount.shape).sort()).toEqual(['accountType', 'book', 'cash', 'id', 'institution', 'market', 'name', 'numberLast4', 'unrealized']);
    expect(custodialAccount.safeParse({ ...item, createdAt: '2026-12-04' }).success).toBe(false);
    expect(custodialAccount.safeParse({ ...item, accountNumber: '12345678901234' }).success).toBe(false);
    expect(custodialAccount.safeParse({ ...item, numberLast4: '12345' }).success).toBe(false);
    expect(custodialAccount.safeParse({ ...item, numberLast4: 'ab12' }).success).toBe(false);
  });
  it('holds amounts to decimal text  [red if: a number or a float form passes]', () => {
    expect(custodialAccount.safeParse({ ...item, book: '-1204.0000' }).success).toBe(true);
    for (const v of [1204, '1e3', '1,204.00', '', '1.23456', 'NaN']) expect(custodialAccount.safeParse({ ...item, book: v }).success, String(v)).toBe(false);
  });
});
