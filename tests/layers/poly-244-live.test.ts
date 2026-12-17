// POLY-244 (the lead's plan, item 4; seceng-238 F2): manual-reads' LIVE cannot be used without its entity filter. Its own text carries
// `e.entity_id = ${entityId}::uuid`, beside the reversal probe's `r.entity_id = ${entityId}::uuid`, so a caller that forgets to write the
// filter still reads only the entity's rows. Static. Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = readFileSync(join(root, 'packages/ledger/src/manual-reads.ts'), 'utf8');

/** The text of `export const LIVE = ...` up to the statement's end: the closing backtick of its sql template and the `;` after it. */
function liveText(): string {
  const at = src.search(/^export const LIVE\b/m);
  expect(at, 'manual-reads.ts exports LIVE').toBeGreaterThanOrEqual(0);
  const end = src.indexOf('`;', at);
  expect(end, 'LIVE ends with its sql template').toBeGreaterThan(at);
  return src.slice(at, end + 2);
}

describe('POLY-244 item 4: LIVE carries its entity filter', () => {
  it('LIVE\'s own text filters journal_entry e on the entity it is given  [red if: LIVE leaves e\'s entity filter to its caller]', () => {
    const live = liveText();
    expect(live, 'LIVE takes the entity id').toMatch(/^export const LIVE = \(entityId: string\)/);
    expect(live, 'e.entity_id = ${entityId}::uuid inside LIVE').toMatch(/\be\.entity_id = \$\{entityId\}::uuid/);
    expect(live, 'the reversal probe keeps its own filter').toMatch(/\br\.entity_id = \$\{entityId\}::uuid/);
  });

  it('every caller passes the same entity its read filters on  [red if: a caller hands LIVE another id]', () => {
    const files = ['packages/ledger/src/manual-reads.ts', 'packages/ledger/src/dashboard.ts'];
    const calls = files.flatMap((f) => [...readFileSync(join(root, f), 'utf8').matchAll(/\$\{LIVE\(([^)]*)\)\}/g)].map((m) => `${f}: ${m[1]}`));
    expect(calls.length, 'LIVE is used (manual-reads and the dashboard)').toBeGreaterThanOrEqual(4);
    expect(calls.filter((c) => !c.endsWith(': entityId'))).toEqual([]);
  });
});
