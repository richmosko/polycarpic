// POLY-194: a page under a nav item's path keeps that item current and names the top bar (Custodial Accounts › Connections).
// Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { inSection, pageTitle } from './nav';

describe('a section under a nav item', () => {
  it('names the top bar by the item and keeps it current [red if: the nested page reads as Polycarpic or no item is current]', () => {
    expect(pageTitle('/custodial-accounts/connections', 200)).toBe('Custodial Accounts');
    expect(inSection('/custodial-accounts', '/custodial-accounts/connections')).toBe(true);
    expect(inSection('/custodial-accounts', '/custodial-accounts')).toBe(true);
  });
  it('does not match a path that only starts with the same letters [red if: the match is a bare prefix]', () => {
    expect(inSection('/tax', '/taxation')).toBe(false);
    expect(pageTitle('/taxation', 200)).toBe('Polycarpic');
  });
  it('an error status still wins [red if: a 404 under a section keeps the section title]', () => {
    expect(pageTitle('/custodial-accounts/connections', 404)).toBe('Page not found');
  });
});
