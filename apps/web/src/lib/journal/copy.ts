// The words of the hand-entry controls outside the dialogs (DESIGN § Journal entries by hand, Where it starts).
import { journalId } from '../transactions/requests';

export const ENTRY_MENU = {
  entryOnAccount: 'New journal entry on this account',
  setOpening: 'Set opening balance',
  adjust: 'Adjust balance',
  openingTaken: (journalNumber: string) => `It has an opening balance, ${journalId(journalNumber)}. To change it, use Correct entry on that entry.`,
  adjustNoImports: 'Available after its first import: an adjustment plugs a difference with what the feed brings in.',
  openingNoImports: 'Available after its first import, so its date can sit before the feed.',
} as const;

/** The source line of a hand entry on Posted, and the label above its legs. */
export const SOURCE_LABEL = { entry: 'Manual journal entry', opening: 'Opening balance', adjustment: 'Reconciliation adjustment' } as const;

/** The line under the account list of New journal entry and of Adjust balance's Other side (DESIGN § Journal entries by hand, § Entries on linked accounts). */
export const PICKER_FOOT =
  'Not listed: bank, brokerage and card accounts, which their imports fill (Adjust balance on Custodial Accounts plugs a difference); inactive accounts; and accounts the books keep for themselves.';
export const ADJUST_PICKER_FOOT =
  '3200 Reconciliation adjustments first, then every account New journal entry lists. Not listed: bank, brokerage and card accounts; inactive accounts; and the other accounts the books keep for themselves.';
