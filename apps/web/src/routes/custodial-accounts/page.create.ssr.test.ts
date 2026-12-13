// POLY-192d (security-conditions.md condition 1, 5): the create control is decided on the server from canManage and is absent from a viewer's rendered
// markup (not hidden by CSS); the form posts, never gets. Rendered through svelte/server. Titles end [red if: <mutation>]. Red today: no control exists.
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/navigation', () => ({ invalidateAll: async () => {}, goto: async () => {} }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://x/custodial-accounts'), data: {} } }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
import Page from './+page.svelte';

const totals = { count: 0, market: null, book: '0.0000', cash: '0.0000', unrealized: null, owed: null, net: null, netOf: 'book' };
const acct = { id: '0f8fad5b-d9cb-469f-a165-708677289501', name: 'Checking', institution: 'Bank Y', accountType: 'checking', numberLast4: '1234', book: '100.0000', cash: '100.0000', market: '100.0000', unrealized: '0.0000' };
const grp = (key: string, label: string) => ({ key, label, count: 1, market: '100.0000', book: '100.0000', cash: '100.0000', accounts: [acct] });
const html = (canManage: boolean, empty: boolean) =>
  render(Page as never, {
    props: {
      data: {
        entityId: 'e', entity: { id: 'e', name: 'Trust E' }, canManage, groupBy: 'institution', pricesAvailable: false, totals: { ...totals, count: empty ? 0 : 1 },
        linked: {}, entryAccounts: [],
        byInstitution: empty ? [] : [grp('bank y', 'Bank Y')], byType: empty ? [] : [grp('checking', 'Checking')],
      },
    } as never,
  }).body;

describe('the New account control on the server render', () => {
  it.each([[true, 'an owner or manager'], [false, 'a viewer']])('%s: control present only when canManage  [red if: the control is drawn for a viewer, or missing for a manager]', (can) => {
    for (const empty of [true, false]) {
      const out = html(can, empty);
      // the button, not the empty-state sentence that also says "New account"
      expect(/<button[^>]*aria-haspopup="dialog"[^>]*>(?:(?!<\/button>)[\s\S])*New account/.test(out), `canManage=${can} empty=${empty}`).toBe(can);
    }
  });
  it('a viewer markup carries no dialog, no form and no field label of the form, not even hidden  [red if: the dialog is shipped and hidden by CSS]', () => {
    const out = html(false, true);
    for (const bad of ['New custodial account', 'Account name', 'Last 4 of the account number', 'Add account', '<form', 'role="dialog"']) expect(out, bad).not.toContain(bad);
  });
  it('the empty copy follows the role: Add the first with New account for a manager, the owner-or-manager line for a viewer  [red if: the copy is the old "not set up yet" or swapped]', () => {
    expect(html(true, true)).toContain('Add the first with New account.');
    expect(html(true, true)).not.toContain('not set up yet');
    expect(html(false, true)).toContain('An owner or manager of this entity adds them.');
    expect(html(false, true)).not.toContain('Add the first with New account.');
  });
});
