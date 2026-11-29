// POLY-170 (seceng-170 @ aa5481a9, e7e38070): did the burst hash, and at the cap? `memory.peak - idle` of one container, read after round
// BAND_ROUND, while only the test's own healthcheck has run beside the load. The ends are midpoints of measured rises: one hash in flight rises
// about 58 MiB, two about 90 to 98, three about 121 (process/cairn/reviews/POLY-170/). Below: the cap fell to 1 or the load never overlapped.
// Above: more than two ran at once, which a 256 MiB limit's margin alone would not show.
export const RISE_MIN_MIB = 75;
export const RISE_MAX_MIB = 112;
export const BAND_ROUND = 6;

/** null when the rise is inside the band; otherwise what is wrong with it. */
export function riseOutsideBand(rise: number): string | null {
  if (!Number.isFinite(rise)) return 'the rise over idle was not read';
  const at = `the peak rose ${Math.round(rise * 10) / 10} MiB over idle`;
  if (rise < RISE_MIN_MIB) return `${at}, below ${RISE_MIN_MIB}: fewer than two hashes ran at once`;
  if (rise > RISE_MAX_MIB) return `${at}, above ${RISE_MAX_MIB}: more than two hashes ran at once`;
  return null;
}
