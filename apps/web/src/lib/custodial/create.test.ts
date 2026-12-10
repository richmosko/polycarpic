// POLY-192d: the New account form's rules and words (DESIGN section 5.5; security-conditions.md condition 4 and section 1, outcome B).
// The words come from CREATE_COPY, the one source the dialog also renders from; the tests never retype them. Titles end [red if: <mutation>].
// Red today: create.ts does not exist.
import { describe, expect, it } from 'vitest';
import { createCustodialBody } from '../api/schemas';
import { CREATE_COPY, hasLongDigitRun, validateCreate } from './create';

const ok = { name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: '' };

describe('validateCreate', () => {
  it('a full, right form has no errors (positive)  [red if: a valid form is refused]', () => {
    expect(validateCreate(ok)).toBeNull();
    expect(validateCreate({ ...ok, numberLast4: 'ab12' })).toBeNull();
  });
  it('each message is its own copy, under its own field  [red if: a message is retyped, swapped or missing]', () => {
    expect(validateCreate({ ...ok, name: '' })).toEqual({ name: CREATE_COPY.nameEmpty });
    expect(validateCreate({ ...ok, institution: '' })).toEqual({ institution: CREATE_COPY.institutionEmpty });
    expect(validateCreate({ ...ok, accountType: '' })).toEqual({ accountType: CREATE_COPY.typeEmpty });
    expect(validateCreate({ ...ok, numberLast4: '123' })).toEqual({ numberLast4: CREATE_COPY.last4Bad });
    expect(validateCreate({ name: '', institution: '', accountType: '', numberLast4: '1' })).toEqual({
      name: CREATE_COPY.nameEmpty, institution: CREATE_COPY.institutionEmpty, accountType: CREATE_COPY.typeEmpty, numberLast4: CREATE_COPY.last4Bad,
    });
  });
  it('name and institution are trimmed before the check: blanks are empty  [red if: spaces pass as a name]', () => {
    expect(validateCreate({ ...ok, name: '   ' })).toEqual({ name: CREATE_COPY.nameEmpty });
    expect(validateCreate({ ...ok, institution: ' \t ' })).toEqual({ institution: CREATE_COPY.institutionEmpty });
    expect(validateCreate({ ...ok, name: '  Main  ' })).toBeNull();
  });
  it.each(['123', '12345', '12-3', '１２３４', '1234567890123456'])('last 4 "%s" is refused, never cut to four  [red if: a longer or wider value passes]', (v) => {
    expect(validateCreate({ ...ok, numberLast4: v })).toEqual({ numberLast4: CREATE_COPY.last4Bad });
  });
  it('last 4 left empty is fine; 4 letters or digits are fine (positive)  [red if: optional becomes required]', () => {
    expect(validateCreate({ ...ok, numberLast4: '' })).toBeNull();
    expect(validateCreate({ ...ok, numberLast4: '9z9A' })).toBeNull();
  });
  it('what the page accepts, the API schema accepts, and the reverse for each refused value  [red if: the two rules drift]', () => {
    for (const [form, accepts] of [[ok, true], [{ ...ok, numberLast4: 'AB12' }, true], [{ ...ok, name: 'x'.repeat(80) }, true], [{ ...ok, name: 'x'.repeat(81) }, false], [{ ...ok, numberLast4: '12345' }, false]] as const) {
      const body = { name: form.name.trim(), institution: form.institution.trim(), accountType: form.accountType, ...(form.numberLast4 ? { numberLast4: form.numberLast4 } : {}) };
      expect(validateCreate(form) === null, JSON.stringify(form)).toBe(accepts);
      expect(createCustodialBody.safeParse(body).success, JSON.stringify(form)).toBe(accepts);
    }
  });
});

describe('R-41 is B (warn): a run of 7 or more digits', () => {
  it.each([
    ['six digits', 'Trust 201912', false],
    ['seven digits', 'Checking 1234567', true],
    ['sixteen digits', '1234567890123456', true],
    ['seven full-width digits', 'Checking １２３４５６７', true],
    ['seven Arabic-Indic digits', 'Acct ١٢٣٤٥٦٧', true],
    ['digits split by a space', 'Checking 1234 567', false],
    ['no digits', 'Primary Checking', false],
    ['digits split by a letter', '123456x789', false],
  ])('%s: warn is %s  [red if: the threshold is not 7, a digit class is missed, or a split run counts]', (_l, text, warn) => {
    expect(hasLongDigitRun(text)).toBe(warn);
  });
  it('a warning is not an error: validateCreate accepts a form with a long run (the user may confirm)  [red if: the warning is built as a refusal]', () => {
    expect(validateCreate({ ...ok, name: 'Checking 12345678' })).toBeNull();
    expect(validateCreate({ ...ok, institution: 'Bank 12345678' })).toBeNull();
  });
  it('the warning copy names its field and carries the confirm word, from the one source  [red if: the field is not named or the confirm is retyped]', () => {
    expect(CREATE_COPY.numberWarn('name')).not.toBe(CREATE_COPY.numberWarn('institution'));
    expect(CREATE_COPY.saveAnyway).toMatch(/save anyway/i);
  });
});
