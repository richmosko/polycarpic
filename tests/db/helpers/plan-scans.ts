// The scan nodes of an EXPLAIN (ANALYZE, FORMAT JSON) plan, with the rows each read. One copy for every plan test (POLY-244: two copies
// let the bitmap gap come back in one of them).
/** `index`: a Bitmap Index Scan, counted in index entries (dead tuples included), so held to the bound over its loops but not to the per-loop own count. */
export type ScanNode = { type: string; relation: string; read: number; perLoop: number; index?: boolean };
/**
 * Every scan node with its relation and the rows it read in one loop (returned plus removed by a filter or recheck), and over all loops.
 * A Bitmap Index Scan has no relation of its own: it counts against the Bitmap Heap Scan above it, with the index entries it matched
 * (POLY-244: a BitmapAnd whose entity-wide index matched every line of the entity once per outer row, while its heap node read 2 rows a loop).
 */
export function scansOf(plan: any, out: ScanNode[] = [], heap?: string): ScanNode[] {
  const loops = plan['Actual Loops'] ?? 1;
  if (plan['Relation Name']) {
    const perLoop = (plan['Actual Rows'] ?? 0) + (plan['Rows Removed by Filter'] ?? 0) + (plan['Rows Removed by Index Recheck'] ?? 0);
    out.push({ type: plan['Node Type'], relation: plan['Relation Name'], read: perLoop * loops, perLoop });
  } else if (plan['Node Type'] === 'Bitmap Index Scan' && heap) {
    const perLoop = plan['Actual Rows'] ?? 0;
    out.push({ type: `Bitmap Index Scan ${plan['Index Name']}`, relation: heap, read: perLoop * loops, perLoop, index: true });
  }
  const below = plan['Node Type'] === 'Bitmap Heap Scan' ? plan['Relation Name'] : /^Bitmap(?:And|Or)$/.test(plan['Node Type']) ? heap : undefined;
  for (const p of plan.Plans ?? []) scansOf(p, out, below);
  return out;
}
