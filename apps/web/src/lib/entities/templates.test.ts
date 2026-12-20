// POLY-209 ruling §6: the chooser's texts as the spec and drawing give them (DESIGN § Chart templates @ f0bd8d48).
import { describe, expect, it } from 'vitest';
import { TPL_COPY, copyCounts, createdToast, ownTemplate, previewSubtitle, readRefusal, refusalText, sourceLine, templateCounts, type Template } from './templates';

const T: Record<string, Template> = {
  person: { key: 'person', categories: 71, others: 0, othersEquity: false, suggests: ['person', 'household'] },
  trust: { key: 'trust', categories: 49, others: 6, othersEquity: true, suggests: ['trust'] },
  corporation: { key: 'corporation', categories: 64, others: 6, othersEquity: false, suggests: ['business'] },
  bare: { key: 'bare', categories: 0, others: 0, othersEquity: false, suggests: ['holding'] },
};
const ALL = Object.values(T);
const SRC = { id: 's', name: 'Mosko Consulting Inc.', type: 'business', categories: 64, others: 6 };

describe('the chooser', () => {
  it('each type starts on its own template  [red if: Business does not preselect Corporation]', () => {
    expect((['person', 'household', 'trust', 'business', 'holding'] as const).map((t) => ownTemplate(t, ALL))).toEqual(['person', 'person', 'trust', 'corporation', 'bare']);
  });
  it('count lines: equity accounts for the Trust, balance-sheet accounts for the Corporation, the bare line', () => {
    expect(ALL.map(templateCounts)).toEqual(['71 categories', '49 categories, 6 equity accounts', '64 categories, 6 balance-sheet accounts', 'No categories: Income and the three expense groups, empty']);
  });
  it('a copy source’s line, and the muted one with nothing to copy', () => {
    expect(sourceLine({ ...SRC, type: 'trust', categories: 50, others: 7 })).toBe('Trust · 50 categories, 7 other accounts');
    expect(sourceLine({ ...SRC, type: 'holding', categories: 0, others: 0 })).toBe('Holding · Nothing to copy: no categories or accounts added yet');
    expect(copyCounts(SRC)).toBe('64 categories, 6 other accounts, as they are when you create it');
  });
  it('the caution note names the template, the type and the name  [red if: worded otherwise]', () => {
    expect(TPL_COPY.caution('corporation', 'trust', 'Family Trust')).toBe('Corporation isn’t the template suggested for a Trust. Use it if it fits: nothing is added until you create Family Trust, and its accounts can be changed after.');
  });
  it('the created toasts  [red if: the counts or their words differ]', () => {
    expect(createdToast('Family Trust', { template: T.trust! })).toBe('Created Family Trust with the Trust template: 49 categories and 6 equity accounts.');
    expect(createdToast('Acme', { template: T.corporation! })).toBe('Created Acme with the Corporation template: 64 categories and 6 balance-sheet accounts.');
    expect(createdToast('Holdco', { template: T.bare! })).toBe('Created Holdco. It starts with the four category groups, empty: add categories on its Chart of accounts.');
    expect(createdToast('Family Trust', { source: SRC, categories: 64, others: 6 })).toBe('Created Family Trust with a copy of Mosko Consulting Inc.’s chart: 64 categories and 6 other accounts, numbers kept.');
  });
  it('Preview subtitles as drawn', () => {
    expect(previewSubtitle('Family Trust', { template: T.trust! })).toBe('What Family Trust starts with: 49 categories under Income and the three expense groups, and 6 accounts under Equity. Nothing is added until you create it.');
    expect(previewSubtitle('Mosko Consulting Inc.', { template: T.corporation! })).toBe(
      'What Mosko Consulting Inc. starts with: 64 categories under Income and the three expense groups, and 6 balance-sheet accounts. Its groups read Operating expenses, Deductible contributions and Non-deductible expenses. Nothing is added until you create it.',
    );
    expect(previewSubtitle('Family Trust', { source: SRC })).toBe('What Family Trust starts with: Mosko Consulting Inc.’s 64 active categories and 6 balance-sheet accounts, with their numbers and its group names. Nothing is copied until you create it.');
  });
});

describe('copy refusals', () => {
  it('reads each refusal body; anything else is no refusal  [red if: a body without its fields is taken]', () => {
    expect(readRefusal(404, { code: 'copy_source' })).toEqual({ code: 'copy_source' });
    expect(readRefusal(422, { code: 'copy_too_large', cap: 500 })).toEqual({ code: 'copy_too_large', cap: 500 });
    expect(readRefusal(422, { code: 'copy_row', number: '1605', name: 'Accumulated depreciation', reason: 'bad_number' })).toMatchObject({ reason: 'bad_number' });
    expect(readRefusal(422, { code: 'copy_row', number: '1605' })).toBeNull();
    expect(readRefusal(500, { code: 'copy_source' })).toBeNull();
  });
  it('the texts, the cap from the answer', () => {
    expect(refusalText({ code: 'copy_too_large', cap: 500 }, 'Tpl Big Holding')).toBe('Tpl Big Holding has more accounts than can be copied at once (the limit is 500). Nothing was created. Choose a built-in template and add the rest by hand.');
    expect(refusalText({ code: 'copy_row', number: '9', name: 'X', reason: 'what' }, 'S')).toBe('9 X couldn’t be copied. Nothing was created. Choose another template, or try again later.');
    expect(refusalText({ code: 'copy_row', number: '1605', name: 'Accumulated depreciation', reason: 'bad_number' }, 'Tpl Broken Co')).toContain('or change that account in Tpl Broken Co first.');
  });
});
