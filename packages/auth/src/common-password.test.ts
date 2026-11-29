// POLY-168 (ruling @ ecc85d89 R1, R2; seceng P5, P13). The common-password check module. Pure: no database. The route behaviour is in
// tests/db/provider-routes.test.ts. Titles end with [red if: <mutation>].
// Names assumed from the ruling: commonPasswordCheck, SET_PATHS, normalise, isCommonPassword(set, pw) -> boolean, commonPasswordList().
import { describe, expect, it } from 'vitest';
import { SET_PATHS, commonPasswordCheck, commonPasswordList, isCommonPassword, normalise } from './common-password.ts';

describe('R1: the seam', () => {
  it('the plugin id is common-password  [red if: the plugin is renamed or absent]', () => {
    expect(commonPasswordCheck().id).toBe('common-password');
  });
  it('the checked set is exactly the three HTTP set paths  [red if: a set path is dropped, or a sign-in or verify path is added]', () => {
    expect([...SET_PATHS].sort()).toEqual(['/change-password', '/reset-password', '/sign-up/email']);
  });
});

describe('P5: one matching rule', () => {
  const cases: [string, string, string][] = [
    ['case', 'PASSWORD1234', 'password1234'],
    ['surrounding spaces and a tab', ' \tpassword1234  ', 'password1234'],
    ['full-width digits and letters (NFKC)', 'ｐａｓｓｗｏｒｄ１２３４', 'password1234'],
    ['a ligature (NFKC)', 'ﬁreﬁghter1', 'firefighter1'],
    ['inner spaces are kept', 'pass word 1234', 'pass word 1234'],
  ];
  for (const [label, input, out] of cases)
    it(`${label}  [red if: that step of NFKC, trim, toLowerCase is dropped, or inner spaces are removed]`, () => {
      expect(normalise(input)).toBe(out);
    });
});

describe('the lookup', () => {
  const set = new Set(['password1234']);
  it('a listed value is common in any case, with surrounding spaces and full-width  [red if: the candidate is not normalised]', () => {
    for (const pw of ['password1234', 'PassWord1234', '  password1234 ', 'ｐａｓｓｗｏｒｄ１２３４']) expect(isCommonPassword(set, pw), pw).toBe(true);
  });
  it('the whole value only: a listed entry inside a longer password, a prefix of it and an inner-space variant are not common  [red if: substring, prefix or space-stripping match]', () => {
    for (const pw of ['xxpassword1234', 'password1234 and a quiet harbour', 'password123', 'password 1234']) expect(isCommonPassword(set, pw), pw).toBe(false);
  });
  it('P13: an empty or unloaded set throws, it never accepts  [red if: the guard is removed, so no list means every password passes]', () => {
    for (const bad of [new Set<string>(), undefined, null]) {
      let thrown: unknown;
      let returned: unknown = 'nothing';
      try { returned = isCommonPassword(bad as never, 'a quiet harbour at dawn'); } catch (e) { thrown = e; }
      expect(returned, String(bad)).toBe('nothing');
      expect(thrown, String(bad)).toBeInstanceOf(Error);
      expect((thrown as { statusCode?: number }).statusCode ?? 500, String(bad)).toBe(500);
    }
  });
  it('the bundled list loads, holds known common passwords of 10 or more, and not an unlisted one  [red if: the list is empty, unfiltered or not wired]', () => {
    const bundled = commonPasswordList();
    for (const pw of ['1234567890', 'qwertyuiop', 'password123', 'polycarpic']) expect(isCommonPassword(bundled, pw), pw).toBe(true);
    for (const pw of ['correct horse battery staple 1', 'Zq7#vK2mXp']) expect(isCommonPassword(bundled, pw), pw).toBe(false);
    expect(commonPasswordList(), 'memoised').toBe(bundled);
  });
});
