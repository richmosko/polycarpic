// POLY-216f, SC8 (seceng-conditions.md) and ruling §2 "Type": every writer carries a marker. `EntryInput.sourceRef` is required and typed to the four
// values; `correctEntry`'s replacement takes it too. The assertions are compile-time: `pnpm --filter @poly/ledger typecheck` fails while
// `sourceRef` is optional (each @ts-expect-error below is then an unused directive, TS2578) and while it accepts any string. The runtime case only
// keeps the file in vitest's list. Red before 0054's build: sourceRef is `string | undefined` today.
import { describe, expect, it } from 'vitest';
import type { EntryInput } from './index.ts';
import { correctEntry } from './index.ts';

const base = { entityId: 'e', postingDate: '2026-01-15', description: 'd', lines: [] };

// @ts-expect-error a missing marker does not compile (SC8: no writer without one)
export const noMarker: EntryInput = { ...base };
// @ts-expect-error a marker outside the four does not compile
export const strayMarker: EntryInput = { ...base, sourceRef: 'src-1' };
// @ts-expect-error null is not a marker: only a reversal is unmarked, and writeReversal writes it itself
export const nullMarker: EntryInput = { ...base, sourceRef: null };
// Positive controls: each of the four compiles.
export const four: EntryInput[] = (['import', 'manual', 'opening', 'adjustment'] as const).map((sourceRef) => ({ ...base, sourceRef }));

// The replacement of a correction takes a marker too (its parameter list is the second place a marker can be dropped).
type Replacement = NonNullable<Parameters<typeof correctEntry>[2]>;
// @ts-expect-error a replacement without a marker does not compile
export const noReplacementMarker: Replacement = { postingDate: '2026-01-15', description: 'd', lines: [] };

describe('SC8 (compile-time; see the typecheck)', () => {
  it('the four markers are all there is', () => {
    expect(four.map((e) => e.sourceRef)).toEqual(['import', 'manual', 'opening', 'adjustment']);
  });
});
