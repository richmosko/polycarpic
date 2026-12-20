// POLY-242, ruling K8 and K9 @ fdeb90acd (§1 inventory): every read-only view of a posted entry draws its lines through the one debitFirst and
// the Debit/Credit columns; the forms, the stored order, the read's ORDER BY and the exports do not change. The views fetch or sit in a popover,
// so the order on screen is pinned in tests/e2e/journal-form.spec.ts; this file pins where the rule lives. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const VIEWS = ['./EntryDetail.svelte', '../journal/ManualPopover.svelte', '../journal/ImportPopover.svelte'];
// ruling §5 @ 6574b338f: forms and previews of entries not yet posted keep entered order.
const FORMS = ['../journal/EntryLines.svelte', '../journal/OpeningDialog.svelte', '../journal/AdjustDialog.svelte', '../transactions/DraftRow.svelte', '../transactions/LineGrid.svelte', '../transactions/UngroupDialog.svelte', '../transactions/CombineDialog.svelte', '../transactions/CorrectImportDialog.svelte'];

describe('the journal form lives in one place (K8, K9)', () => {
  it.each(VIEWS)('%s orders its lines with debitFirst and draws the Debit and Credit columns  [red if: a view keeps the stored order or its own sort]', (f) => {
    const s = src(f);
    expect(s).toMatch(/import \{[^}]*\bdebitFirst\b[^}]*\} from '[^']*gl\/register'|import \{[^}]*\bdebitFirst\b[^}]*\} from '\.\/register'/);
    expect(s).toMatch(/debitFirst\(/);
    expect(s).toContain('trail-dr');
    expect(s).toContain('trail-cr');
    expect(s).toContain('trail-row-cr');
  });
  it.each(VIEWS)('%s sorts no lines by itself  [red if: a view reorders by side on its own]', (f) => {
    expect(src(f)).not.toMatch(/lines\)?\]?\.sort\(|\.sort\([^)]*side/);
  });
  it('legAmount is used only by EntryDetail (K9)', () => {
    for (const f of VIEWS.slice(1)) expect(src(f), f).not.toMatch(/\blegAmount\b/);
  });
  it.each(FORMS)('%s keeps the order typed or stored: it never calls debitFirst  [red if: a form or a draft is reordered]', (f) => {
    expect(src(f)).not.toMatch(/\bdebitFirst\b/);
  });
  it('the read keeps ORDER BY entry, line_no; the exports never call debitFirst  [red if: the fix sorts in SQL or in an export]', () => {
    expect(src('../../../../../packages/ledger/src/gl-reads.ts')).toContain('ORDER BY l.entry_id, l.line_no');
    for (const f of ['export.ts', 'export-tables.ts']) expect(src(`../../../../../packages/ledger/src/${f}`), f).not.toMatch(/debitFirst|side\s*===\s*'debit'\s*\?\s*-1/);
    expect(src('../export/download.ts')).not.toMatch(/\bdebitFirst\b/);
  });
});
