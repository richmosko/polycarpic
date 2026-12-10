// POLY-192d: the New account form's rules and words (DESIGN section 5.5; security-conditions.md condition 4 and section 1, outcome B).
// The words come from CREATE_COPY, the one source the dialog also renders from; the tests never retype them. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { createCustodialBody } from '../api/schemas';
import { bodyOf, CREATE_COPY, hasLongDigitRun, validateCreate, type Values } from './create';

const ok: Values = { name: 'Primary Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: '' };
const E = { name: CREATE_COPY.nameEmpty, institution: CREATE_COPY.institutionEmpty, accountType: CREATE_COPY.typeEmpty, numberLast4: CREATE_COPY.last4Bad };
const check = (v: Values) => validateCreate(v) ?? {};

describe('check', () => {
  it('a full, right form has no errors (positive)  [red if: a valid form is refused]', () => {
    expect(check(ok)).toEqual({});
    expect(check({ ...ok, numberLast4: 'ab12' })).toEqual({});
  });
  it('each message is its own copy, under its own field  [red if: a message is retyped, swapped or missing]', () => {
    expect(check({ ...ok, name: '' })).toEqual({ name: E.name });
    expect(check({ ...ok, institution: '' })).toEqual({ institution: E.institution });
    expect(check({ ...ok, accountType: '' })).toEqual({ accountType: E.accountType });
    expect(check({ ...ok, numberLast4: '123' })).toEqual({ numberLast4: E.numberLast4 });
    expect(check({ name: '', institution: '', accountType: '', numberLast4: '1' })).toEqual({ name: E.name, institution: E.institution, accountType: E.accountType, numberLast4: E.numberLast4 });
  });
  it('name and institution are trimmed before the check: blanks are empty  [red if: spaces pass as a name]', () => {
    expect(check({ ...ok, name: '   ' })).toEqual({ name: E.name });
    expect(check({ ...ok, institution: ' \t ' })).toEqual({ institution: E.institution });
    expect(check({ ...ok, name: '  Main  ' })).toEqual({});
  });
  it('80 characters pass and 81 get the one length message, after trimming  [red if: the bound moves or the message is another copy]', () => {
    expect(check({ ...ok, name: 'n'.repeat(80), institution: 'i'.repeat(80) })).toEqual({});
    expect(check({ ...ok, name: `  ${'n'.repeat(80)}  ` })).toEqual({});
    expect(check({ ...ok, name: 'n'.repeat(81), institution: 'i'.repeat(81) })).toEqual({ name: CREATE_COPY.tooLong, institution: CREATE_COPY.tooLong });
  });
  it('a type that is not one of the six is refused  [red if: any string passes as a type]', () => {
    expect(check({ ...ok, accountType: 'loan' })).toEqual({ accountType: E.accountType });
  });
  it.each(['123', '12345', '12-3', '１２３４', '1234567890123456'])('last 4 "%s" is refused, never cut to four  [red if: a longer or wider value passes]', (v) => {
    expect(check({ ...ok, numberLast4: v })).toEqual({ numberLast4: E.numberLast4 });
  });
  it('last 4 left empty is fine; 4 letters or digits are fine (positive)  [red if: optional becomes required]', () => {
    expect(check({ ...ok, numberLast4: '' })).toEqual({});
    expect(check({ ...ok, numberLast4: '9z9A' })).toEqual({});
  });
});

describe('bodyOf: what is sent', () => {
  it('is trimmed, and leaves an empty last 4 out rather than sending ""  [red if: "" or an extra key is sent]', () => {
    expect(bodyOf({ ...ok, name: ' Main ', institution: ' Bank Y ' })).toEqual({ name: 'Main', institution: 'Bank Y', accountType: 'checking' });
    expect(bodyOf({ ...ok, numberLast4: 'ab12' })).toMatchObject({ numberLast4: 'ab12' });
    expect(Object.keys(bodyOf(ok)).sort()).toEqual(['accountType', 'institution', 'name']);
  });
  it('what the page accepts, the API schema accepts, and the reverse for each refused value  [red if: the two rules drift]', () => {
    for (const [form, accepts] of [[ok, true], [{ ...ok, numberLast4: 'AB12' }, true], [{ ...ok, name: 'x'.repeat(80) }, true], [{ ...ok, name: 'x'.repeat(81) }, false], [{ ...ok, numberLast4: '12345' }, false]] as const) {
      const ours = Object.keys(check(form)).length === 0 && createCustodialBody.safeParse(bodyOf(form)).success;
      const theirs = createCustodialBody.safeParse(bodyOf(form)).success && Object.keys(check(form)).length === 0;
      expect(ours, JSON.stringify(form)).toBe(accepts);
      expect(theirs).toBe(accepts);
    }
    // the 81-character name is the page's to refuse only through the server: the schema rejects it, so the page may let it through to a 400
    expect(createCustodialBody.safeParse(bodyOf({ ...ok, name: 'x'.repeat(81) })).success).toBe(false);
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
  it('a warning is not an error: check accepts a form with a long run (the user may confirm)  [red if: the warning is built as a refusal]', () => {
    expect(check({ ...ok, name: 'Checking 12345678' })).toEqual({});
    expect(check({ ...ok, institution: 'Bank 12345678' })).toEqual({});
  });
  it('the warning names which field holds the number: name, institution, or both  [red if: the title does not follow the fields]', () => {
    const t = CREATE_COPY.warnTitle;
    expect(new Set([t(['name']), t(['institution']), t(['name', 'institution'])]).size).toBe(3);
    expect(CREATE_COPY.saveAnyway).toBe('Save anyway');
  });
});
