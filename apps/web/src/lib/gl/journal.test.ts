import { describe, expect, it } from 'vitest';
import { anchorOf, entryLink, linkLine, monthOf, parseJeHash, presetRange, rangeFault, rangeLabel, sameNumber } from './journal';

describe('the #je- hash (G8)', () => {
  it('takes je- and 1 to 19 digits only', () => {
    expect(parseJeHash('#je-000212')).toBe('212');
    expect(parseJeHash('je-0')).toBe('0');
    expect(parseJeHash('#je-1"],x')).toBeNull();
    expect(parseJeHash('#je-')).toBeNull();
    expect(parseJeHash('#je-12345678901234567890')).toBeNull();
    expect(parseJeHash('#journal')).toBeNull();
    expect(parseJeHash('#je-12 ')).toBeNull();
  });
  it('anchors and links', () => {
    expect(anchorOf('212')).toBe('je-000212');
    expect(sameNumber('000212', '212')).toBe(true);
    expect(entryLink('E', 'U', '212')).toBe('/general-ledger?entity=E&focus=U#je-000212');
  });
});

describe('ranges', () => {
  it('presets end today', () => {
    expect(presetRange('month', '2026-09-12')).toEqual({ from: '2026-09-01', to: '2026-09-12' });
    expect(presetRange('last30', '2026-09-12')).toEqual({ from: '2026-08-14', to: '2026-09-12' });
    expect(presetRange('quarter', '2026-09-12')).toEqual({ from: '2026-07-01', to: '2026-09-12' });
    expect(presetRange('ytd', '2026-09-12')).toEqual({ from: '2026-01-01', to: '2026-09-12' });
    expect(presetRange('lastYear', '2026-09-12')).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(presetRange('all', '2026-09-12')).toEqual({ from: '1000-01-01', to: '9999-12-31' });
  });
  it('monthOf', () => {
    expect(monthOf('2026-02-14')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('labels', () => {
    expect(rangeLabel('month', { from: '2026-09-01', to: '2026-09-12' })).toBe('This month · Sep 1 – Sep 12, 2026');
    expect(rangeLabel('all', { from: '1000-01-01', to: '9999-12-31' })).toBe('All dates');
    expect(rangeLabel(null, { from: '2026-07-04', to: '2026-07-10' })).toBe('Jul 4 – Jul 10, 2026');
  });
  it('rangeFault', () => {
    expect(rangeFault('2026-07-04', '2026-07-10')).toBeNull();
    expect(rangeFault('2026-07-11', '2026-07-10')).not.toBeNull();
    expect(rangeFault('2026-02-30', '2026-07-10')).not.toBeNull();
    expect(rangeFault('', '2026-07-10')).not.toBeNull();
  });
});

describe('linkLine', () => {
  it('names the linked entries', () => {
    expect(linkLine({ reverses: '38', reversedBy: null, corrects: [] })).toBe('reversal of JE-000038');
    expect(linkLine({ reverses: '38', reversedBy: null, corrects: [], description: 'Reversal of JE-000038' })).toBeNull();
    expect(linkLine({ reverses: '38', reversedBy: null, corrects: [], description: 'Reversal of December groceries' })).toBe('reversal of JE-000038');
    expect(linkLine({ reverses: null, reversedBy: '43', corrects: [] })).toBe('reversed by JE-000043');
    expect(linkLine({ reverses: null, reversedBy: null, corrects: ['209', '210'] })).toBe('corrects JE-000209, JE-000210');
    expect(linkLine({ reverses: null, reversedBy: null, corrects: [] })).toBeNull();
  });
});
