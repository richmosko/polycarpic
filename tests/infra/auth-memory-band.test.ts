// POLY-170 (seceng-170, security-review.md @ 2ebf6a6d and e7e38070): the burst check's "really hashed, at the cap" band, tested without a box.
// The burst test (deploy-real/1-z-auth-memory) calls this same function; there is no second copy of the comparison.
// The rises are measured ones, in MiB over idle with the healthcheck overlapping (process/cairn/reviews/POLY-170/baseline-amd64.md).
import { describe, expect, it } from 'vitest';
import { RISE_MAX_MIB, RISE_MIN_MIB, riseOutsideBand } from './deploy-real/band.ts';

describe('the burst check\'s rise band', () => {
  it('is 75 to 112 MiB, and both edges pass  [red if: a bound moves or turns exclusive]', () => {
    expect([RISE_MIN_MIB, RISE_MAX_MIB]).toEqual([75, 112]);
    expect(riseOutsideBand(75)).toBeNull();
    expect(riseOutsideBand(112)).toBeNull();
  });

  it('just outside either edge fails, and says which way  [red if: a bound is widened]', () => {
    expect(riseOutsideBand(74.9)).toMatch(/74\.9 MiB.*below 75/);
    expect(riseOutsideBand(112.1)).toMatch(/112\.1 MiB.*above 112/);
  });

  it('one hash in flight (143.1 - 85.2, the largest measured) fails low  [red if: a cap of 1, or a load that never overlapped, passes]', () => {
    expect(riseOutsideBand(143.1 - 85.2)).toMatch(/below/);
  });

  it('two in flight, uncapped baseline at 192m and 256m, pass  [red if: the band refuses the ruled cap]', () => {
    for (const [peak, idle] of [[180.0, 86.6], [175.0, 84.2], [178.9, 84.0], [176.0, 84.8]]) expect(riseOutsideBand(peak! - idle!)).toBeNull();
  });

  it('three in flight (about 121) fails high  [red if: a cap of 3 passes; at 256 MiB the margin alone would let it through]', () => {
    expect(riseOutsideBand(121)).toMatch(/above/);
  });

  it('a rise that was not read fails  [red if: a missing figure passes both comparisons]', () => {
    expect(riseOutsideBand(Number.NaN)).toMatch(/not read/);
  });
});
