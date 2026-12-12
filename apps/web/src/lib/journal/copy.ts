// The words of the hand-entry controls outside the dialogs (DESIGN § Journal entries by hand, Where it starts).
import { journalId } from '../transactions/requests';

export const ENTRY_MENU = {
  entryOnAccount: 'New journal entry on this account',
  setOpening: 'Set opening balance',
  openingTaken: (journalNumber: string) => `It has an opening balance, ${journalId(journalNumber)}. To change it, use Correct entry on that entry.`,
} as const;
