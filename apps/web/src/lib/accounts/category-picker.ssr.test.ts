// POLY-262 K6, K7 and layout B (ruling.md @ fdeb90acd, design.md, seam.md): the picker's closed field, server-rendered. The open tree is
// pinned in tests/e2e/picker-tree.spec.ts (it opens on a click). Titles end [red if: <mutation>].
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import CategoryPicker, { type PickerItem } from './CategoryPicker.svelte';

const LONG = 'Section 1256 contracts, gain or loss, marked to market at year end';
const item = (id: string, number: string, name: string): PickerItem => ({ id, number, name, contra: null, group: { number: '4000', name: 'Income' }, depth: 0, trail: '', parentId: null } as PickerItem);
const ITEMS = [item('a', '4250', LONG), item('b', '4400', 'Interest')];
const html = (value: string | null) => render(CategoryPicker, { props: { items: ITEMS, value, onchoose: () => {}, label: 'Account, line 1', id: 'pk' } }).body;
const button = (h: string) => h.match(/<button[^>]*id="pk"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? '';

describe('the closed field (layout B, K6, K7)', () => {
  it('is a combobox that opens a tree  [red if: aria-haspopup still names a listbox]', () => {
    const b = button(html('a'));
    expect(b).toMatch(/role="combobox"/);
    expect(b).toMatch(/aria-haspopup="tree"/);
    expect(b).toMatch(/aria-expanded="false"/);
    expect(b).toMatch(/aria-controls="pk-list"/);
  });
  it('shows the chosen name only, no account number (layout B)  [red if: the closed field shows 4250]', () => {
    const b = button(html('a'));
    const value = b.match(/<[^>]*data-testid="pk-value"[^>]*>([\s\S]*?)<\/span>/);
    expect(value, 'pk-value').not.toBeNull();
    expect(value![1]).toContain(LONG);
    expect(b.replace(/<[^>]+>/g, ' ')).not.toContain('4250');
  });
  it('cuts the chosen name on one line with an ellipsis, in a block box, its full name in its title  [red if: the value wraps, the cut sits on a flex box, or the full name is lost]', () => {
    const tag = button(html('a')).match(/<[^>]*data-testid="pk-value"[^>]*>/)?.[0] ?? '';
    expect(tag).toMatch(/class="[^"]*\btruncate\b/);
    expect(tag).toMatch(/class="[^"]*\bblock\b/);
    expect(tag).not.toMatch(/class="(?:[^"]*\s)?(inline-)?flex(?=[\s"])/); // display flex; flex-1 (a grow factor) is fine
    expect(tag, 'POLY-261: the full name stays available to a pointer').toContain(`title="${LONG}"`);
  });
});
