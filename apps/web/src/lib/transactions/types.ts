// The shapes the page renders are the posting package's own, from its browser-safe subpath (D56): ruling addenda 7, 8 and 10.
import type { ManagerLine } from '@poly/posting/checks';

export type {
  AccountType,
  LineDTO,
  ManagerLine,
  PostableAccount,
  PickerParent,
  PostedBy,
  PostedRow,
  Proposal,
  ReviewList as ReviewData,
  ReviewRow,
  RuleRef,
  Side,
  Source,
} from '@poly/posting/checks';

/** What the dialog's Save draft and Post hand back; null lines follow the rule. */
export type Submit = { lines: ManagerLine[] | null; memo: string; createRule: boolean };
