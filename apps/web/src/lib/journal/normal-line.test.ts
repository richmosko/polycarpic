import { describe, expect, it } from 'vitest';
import { effectSentence, normalTail, openingTail } from './model';

describe('the text after "Normal balance Dr"', () => {
  it('is empty until there is an amount, then a spaced middle dot and the sentence  [red if: the separator loses its space]', () => {
    expect(normalTail(null)).toBe('');
    expect(`Normal balance Cr${normalTail(effectSentence('liability', 'debit', 'Car loan', 40750n, { normalSide: 'credit', contra: false }))}`).toBe('Normal balance Cr · What you owe on Car loan goes down by $407.50.');
  });
  it('reads the opening line for an asset and for a liability', () => {
    expect(`Normal balance Dr${openingTail('asset', 'Sailboat', '$12,500.00', { normalSide: 'debit', contra: false })}`).toBe('Normal balance Dr · What you own in Sailboat starts at $12,500.00.');
    expect(`Normal balance Cr${openingTail('liability', 'Boat loan', '$9,000.00', { normalSide: 'credit', contra: false })}`).toBe('Normal balance Cr · What you owe on Boat loan starts at $9,000.00.');
    expect(openingTail('asset', 'Sailboat', null, { normalSide: 'debit', contra: false })).toBe('');
  });
});
