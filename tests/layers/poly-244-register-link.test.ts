// POLY-244 (the lead's plan, item 1): the register's link lookup (the entry a row reverses, the entry that reverses it) is one lookup per
// column, each on its own index, never an OR across the two. Static, because the plan of either form on a small instance is the same (the
// policy's indexable entity condition wins on a 21-entry table), and the CI books plan the OR well; the OR's cost showed on Persona 1's
// unanalyzed 12-month book alone (649 entries read x 25 rows, process/cairn/reviews/POLY-244/diag/parent-12). tests/db/page-reads-plan.test.ts
// holds the per-loop read where the entity has more than TOTAL_FLOOR entries. Titles end [red if: <wrong build>].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = readFileSync(join(root, 'packages/ledger/src/gl-reads.ts'), 'utf8');

/** accountRegister's text, to the next top-level export, with SQL `--` comments and `//` comments removed. */
function registerText(): string {
  const at = src.search(/^export async function accountRegister\b/m);
  expect(at, 'gl-reads.ts exports accountRegister').toBeGreaterThanOrEqual(0);
  const rest = src.slice(at + 1);
  const next = rest.search(/^export /m);
  return (next < 0 ? src.slice(at) : src.slice(at, at + 1 + next)).replace(/--[^\n]*/g, '').replace(/\/\/[^\n]*/g, '');
}

describe('POLY-244 item 1: the register links by column', () => {
  it('no OR joins a lookup on reverses_entry_id with one on id  [red if: the link lookup is an "or" across two columns]', () => {
    const text = registerText();
    expect(text, 'the register reads the link columns').toMatch(/reverses_entry_id/);
    const ors = [...text.matchAll(/\bOR\b[\s(]*[a-z_]+\.(?:reverses_entry_id|id)\b[^\n]*/g)].map((m) => m[0].replace(/\s+/g, ' ').slice(0, 100));
    expect(ors).toEqual([]);
  });
});
