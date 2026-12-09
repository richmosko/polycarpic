import type { IconName } from './icons';

export const NAV: readonly { label: string; href: string; icon: IconName }[] = [
  { label: 'Dashboard', href: '/dashboard', icon: 'dashboard' },
  { label: 'Transactions', href: '/transactions', icon: 'transactions' },
  { label: 'General Ledger', href: '/general-ledger', icon: 'ledger' },
  { label: 'Custodial Accounts', href: '/custodial-accounts', icon: 'custodial' },
  { label: 'Allocation', href: '/allocation', icon: 'allocation' },
  { label: 'Tax', href: '/tax', icon: 'tax' },
  { label: 'Reports', href: '/reports', icon: 'reports' },
  { label: 'Entities', href: '/entities', icon: 'entities' },
];

/** A page is in a nav item's section when it is the item's own path or sits under it (Custodial Accounts › Connections). */
export const inSection = (href: string, pathname: string): boolean => pathname === href || pathname.startsWith(`${href}/`);

// The top bar's page title: an error status names its state, an exact nav match its label, anything under /settings "Settings".
export function pageTitle(pathname: string, status: number): string {
  if (status >= 500) return 'Something went wrong';
  if (status >= 400) return 'Page not found';
  const hit = NAV.find((n) => inSection(n.href, pathname));
  if (hit) return hit.label;
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return 'Settings';
  return 'Polycarpic';
}
