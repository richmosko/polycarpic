// POLY-209d (ruling §2 route body, T5): the chart choice on New entity and the number Add account never takes. Titles end [red if: <mutation>].
// Red before the build: createEntityBody takes neither chartTemplate nor copyFrom.
import { describe, expect, it } from 'vitest';
import { createAccountBody, createEntityBody } from './schemas.ts';

const body = { name: 'Family Trust', type: 'trust', taxClassification: 'trust_grantor' };
const SOURCE = '0f8e2b1c-4d3a-4b5c-8d6e-7f8091a2b3c4';

describe('createEntityBody: chartTemplate or copyFrom, at most one', () => {
  it('admits each of the four template keys, for any type  [red if: a key is missing, or tied to the type]', () => {
    for (const chartTemplate of ['person', 'trust', 'corporation', 'bare']) {
      expect(createEntityBody.safeParse({ ...body, chartTemplate }).success, chartTemplate).toBe(true);
      expect(createEntityBody.safeParse({ ...body, type: 'holding', taxClassification: 'parent_pass_through', chartTemplate }).success, `holding ${chartTemplate}`).toBe(true);
    }
  });
  it('keeps the chosen key in the parsed body  [red if: the field is stripped]', () => {
    expect(createEntityBody.parse({ ...body, chartTemplate: 'corporation' })).toMatchObject({ chartTemplate: 'corporation' });
    expect(createEntityBody.parse({ ...body, copyFrom: SOURCE })).toMatchObject({ copyFrom: SOURCE });
  });
  it('admits neither field (the type\'s template)  [red if: a choice becomes required]', () => {
    expect(createEntityBody.safeParse(body).success).toBe(true);
  });
  it('refuses base, an unknown key, an empty string and a non-string  [red if: the enum admits base or any text]', () => {
    for (const chartTemplate of ['base', 'nope', '', 'Trust', 1, null]) expect(createEntityBody.safeParse({ ...body, chartTemplate }).success, JSON.stringify(chartTemplate)).toBe(false);
  });
  it('copyFrom must be a uuid  [red if: any text reaches the copy]', () => {
    for (const copyFrom of ['x', '', `${SOURCE}x`, 42, null]) expect(createEntityBody.safeParse({ ...body, copyFrom }).success, JSON.stringify(copyFrom)).toBe(false);
  });
  it('refuses both fields together  [red if: one silently wins]', () => {
    expect(createEntityBody.safeParse({ ...body, chartTemplate: 'trust', copyFrom: SOURCE }).success).toBe(false);
  });
  it('stays strict: another chart key is refused  [red if: the object strips unknown keys]', () => {
    for (const extra of ['chartNames', 'chart', 'template', 'chart_template']) expect(createEntityBody.safeParse({ ...body, [extra]: 'trust' }).success, extra).toBe(false);
  });
});

describe('createAccountBody: no number (T5)', () => {
  const ok = { parentId: SOURCE, name: 'Sailboat' };
  it('refuses a number, whatever its form; admits the body without it  [red if: createAccountBody gains number]', () => {
    expect(createAccountBody.safeParse(ok).success).toBe(true);
    for (const number of ['1000-001', '5155', 5155]) expect(createAccountBody.safeParse({ ...ok, number }).success, String(number)).toBe(false);
  });
});
