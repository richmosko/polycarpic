// POLY-108e: the page's wording of a figure. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { countOf, figure, maskOf, owedLine } from './display';

describe('figure', () => {
  it('writes money, or a dash that says why  [red if: a null is drawn as $0.00 or as a bare dash]', () => {
    expect(figure('17634.7500', 'No price yet')).toEqual({ text: '$17,634.75' });
    expect(figure(null, 'No price yet')).toEqual({ text: '—', label: 'No price yet' });
    expect(figure(null, 'Not applicable')).toEqual({ text: '—', label: 'Not applicable' });
  });
  it('keeps a real zero as $0.00, not a dash  [red if: zero is treated as absent]', () => {
    expect(figure('0.0000', 'No price yet')).toEqual({ text: '$0.00' });
    expect(figure('0.0000', 'No price yet', true)).toEqual({ text: '$0.00' });
  });
  it('tones a signed figure by its sign  [red if: a loss is drawn as a gain]', () => {
    expect(figure('4100.0000', 'No price yet', true)).toEqual({ text: '+$4,100.00', tone: 'gain' });
    expect(figure('-2250.0000', 'No price yet', true)).toEqual({ text: '−$2,250.00', tone: 'loss' });
  });
  it('draws a card owing money as a negative  [red if: the sign is flipped]', () => {
    expect(figure('-1204.0000', 'No price yet')).toEqual({ text: '−$1,204.00' });
  });
});

describe('words', () => {
  it('counts accounts with the singular  [red if: "1 accounts"]', () => {
    expect(countOf(1)).toBe('1 account');
    expect(countOf(0)).toBe('0 accounts');
    expect(countOf(6)).toBe('6 accounts');
  });
  it('writes the mask whenever one is on file and nothing otherwise  [red if: a mask is hidden or invented]', () => {
    expect(maskOf('4821')).toBe('··4821');
    expect(maskOf(null)).toBeNull();
  });
  it('words the owed line for the drawn #no-prices figures  [red if: net of book reads as net of market]', () => {
    expect(owedLine('-1204.0000', '228440.7500', 'book')).toEqual({ owed: '−$1,204.00', net: '$228,440.75', netWord: 'net book value' });
    expect(owedLine('-1204.0000', '234060.8500', 'market').netWord).toBe('net');
  });
});
