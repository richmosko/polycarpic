import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import JournalToast from './JournalToast.svelte';

// The toast's rules are all scoped under .txn, and Transactions mounts it beside that root: unstyled, its icon filled the page (POLY-211e).
describe('the hand-entry toast', () => {
  it('carries its own .txn host, so it is styled wherever a page mounts it  [red if: the toast sits outside any .txn]', () => {
    for (const note of [
      { kind: 'posted', jid: 'JE-000001', text: 'Dock', amount: '$50.00', entryId: 'e' },
      { kind: 'corrected', original: 'JE-000001', reversal: 'JE-000002', replacement: 'JE-000003', entryId: 'e' },
    ] as const) {
      const html = render(JournalToast, { props: { note, href: '/x', ondismiss: () => {} } }).body;
      expect(html).toMatch(/^(<!--[^>]*-->)*<div class="txn">\s*<div class="toast" role="status">/);
    }
  });
});
