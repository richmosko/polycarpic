// POLY-216e design check V5: the picker's answer for a linked account names it by number, then name (DESIGN § Entries on linked accounts, #picker-linked).
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import NothingFor from './NothingFor.svelte';
import type { EntryAccount } from './types';

const text = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const linked = { id: 'a', number: '1100-001', name: 'Bank Y checking', takes: 'custodial', systemKey: 'custodial' } as unknown as EntryAccount;

describe('NothingFor: a linked account', () => {
  it('reads the account number, then its name  [red if: the number is missing]', () => {
    const out = text(render(NothingFor, { props: { query: 'bank', unlisted: [linked] } }).body);
    expect(out).toContain('Nothing to choose for “bank”. 1100-001 Bank Y checking takes its entries from its imports, on For review');
  });
});
