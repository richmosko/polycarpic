import { describe, expect, it } from 'vitest';
import { keyOf, versionFor, type BankItem } from './bank';

const item = (mapVersion: number | null): BankItem => ({
  provider: 'fake',
  providerCategory: 'TRAVEL_FLIGHTS',
  waiting: 1,
  map: mapVersion === null ? null : { mapId: 'm1', mapVersion, account: null },
});

describe('versionFor', () => {
  it('sends the listed map version, and none for a row never mapped', () => {
    expect(versionFor(item(2), {})).toBe(2);
    expect(versionFor(item(null), {})).toBeUndefined();
  });
  it('sends the version the last save answered with while the re-read list is late', () => {
    const it = item(2);
    expect(versionFor(it, { [keyOf(it)]: 3 })).toBe(3);
  });
  it('sends none after a clear, even though the stale list still shows a map', () => {
    const it = item(2);
    expect(versionFor(it, { [keyOf(it)]: null })).toBeUndefined();
  });
});
