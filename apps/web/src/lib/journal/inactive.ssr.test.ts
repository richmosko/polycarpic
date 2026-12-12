import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import EntryLines from './EntryLines.svelte';
import { editLine } from '../transactions/edit';
import type { EntryAccount } from './types';

const acct = (o: Partial<EntryAccount> & { id: string }): EntryAccount => ({ number: '4250', name: 'Consulting income', path: 'Income › Consulting income', class: 'income', normalSide: 'credit', takes: 'entries', ...o }) as EntryAccount;

describe('a line on an account made inactive since', () => {
  const html = render(EntryLines, {
    props: { lines: [editLine('a', '', 'credit', '75.00')], accounts: [], unlisted: [acct({ id: 'a', takes: 'inactive' })] },
  }).body;
  it('marks the account box invalid  [red if: the line looks fine]', () => {
    expect(html).toContain('aria-invalid="true"');
  });
  it('shows the error in red in place of the Normal balance sentence  [red if: both read, or the error is plain text]', () => {
    expect(html).toMatch(/class="cap-error"[^>]*>Inactive: it takes no new entries\. Choose another account\./);
    expect(html).not.toContain('Normal balance');
  });
});

describe('the popover of an entry with a leg on an inactive account', () => {
  it('puts "(inactive)" straight after the account name, inside the account cell  [red if: it sits apart from the name]', async () => {
    const { default: ManualPopover } = await import('./ManualPopover.svelte');
    const leg = (inactive: boolean) => ({ accountId: 'a', side: 'credit' as const, amount: '75.00', memo: null, path: 'Income › Consulting income', number: '4250', normalSide: 'credit' as const, inactive });
    const row = { source: 'manual', journalNumber: '1', postedDate: '2026-12-11', postedAt: '2026-12-11T10:00:00.000Z', postedBy: { kind: 'manager' }, description: 'x', corrected: false, lines: [leg(true), leg(false)], trail: [] } as never;
    const html = render(ManualPopover, { props: { row, open: true, canPost: false, oncorrect: () => {} } }).body;
    expect(html).toContain('class="leg-acct"');
    expect(html).toMatch(/Consulting income<\/span><\/span>\s*(<!--.*?-->)*\s*<span class="leg-inactive[^"]*"[^>]*>\(inactive\)/s);    expect(html.match(/\(inactive\)/g)).toHaveLength(1);
  });
});
