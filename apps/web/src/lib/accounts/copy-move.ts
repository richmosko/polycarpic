// The words of Move account (DESIGN spec § Moving an account; account-move.html). Pure. A Save refusal names only what its code tells.
import { NATURE_NAMES } from './copy-manage';

/** "two levels" in running text; past nine, the digits. */
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
export const inWords = (n: number): string => WORDS[n] ?? String(n);
const levels = (n: number) => `${inWords(n)} level${n === 1 ? '' : 's'}`;

/** The class an account is in, as a subject ("An asset") and as the place it stays ("Assets"). */
export const CLASS_WORDS: Record<string, { a: string; home: string }> = {
  asset: { a: 'An asset', home: 'Assets' },
  liability: { a: 'A liability', home: 'Liabilities' },
  equity: { a: 'An equity account', home: 'Equity' },
  income: { a: 'An income account', home: 'Income' },
  expense: { a: 'An expense account', home: 'Expenses' },
};

/** The kind of custodial account a place belongs to, for the `custodial` reason. */
const CUSTODIAL_KIND: Record<string, string> = {
  checking: 'A bank account',
  savings: 'A bank account',
  brokerage: 'A brokerage account',
  credit_card: 'A card account',
  crypto_wallet: 'A crypto exchange account',
  tax_authority: 'A tax authority account',
};
const CUSTODIAL_SOURCE: Record<string, string> = {
  checking: 'its bank',
  savings: 'its bank',
  brokerage: 'its brokerage',
  credit_card: 'its card issuer',
  crypto_wallet: 'the exchange',
  tax_authority: 'the tax authority',
};

/** What the books keep an account for, in the `kept` reason. */
const KEPT_FOR: Record<string, string> = {
  cash_in_transit: 'money between two accounts',
  suspense: 'entries waiting for an account',
  opening_balance_equity: 'starting balances',
  expenses: 'the three expense groups',
};

export const MOVE_COPY = {
  item: 'Move',
  title: 'Move',
  sub: (entity: string) => `In ${entity}’s books. It moves with everything under it.`,
  account: 'Account',
  nowUnder: 'Now under',
  movesWith: 'Moves with it',
  movesNothing: 'Nothing: no accounts sit under it',
  movesFlat: (n: number) => `${n} account${n === 1 ? '' : 's'}`,
  movesDeep: (n: number, depth: number) => `${n} accounts in ${levels(depth)}`,
  under: 'Move under',
  placeholder: 'Choose where it goes…',
  help: 'Only the places it can go are listed.',
  classItself: 'The class itself',
  groupItself: 'The group itself',
  footCategory: (group: string, name: string, parent: string) =>
    `Not listed: other groups, since its tax treatment belongs to ${group}; ${name} itself and ${parent}, where it is now; inactive accounts; Uncategorized expenses, which the books keep. Search for one to see why.`,
  footOther:
    'Not listed: other classes; bank, brokerage and card accounts and the accounts under them; accounts the books keep, such as Suspense and Cash in Transit; contra accounts; inactive accounts; the account itself and the accounts under it. Search for one to see why.',
  staysInGroup: (group: string, treatment: string) => `It stays in ${group}: its tax treatment, ${treatment}, belongs to that group.`,
  staysInactive: 'It stays inactive where it goes. Inactive places are listed too, since an inactive account may sit under one.',
  numbers: 'New numbers',
  numbersBefore: 'Choose where it goes to see its new number. Numbers are given by the books, from where an account sits.',
  numbersIntro: (place: string, more: boolean) => `It takes the next free number under ${place}${more ? ', and each account under it takes its number from its parent’s new one' : ''}.`,
  count: (n: number, name: string, scrolls: boolean) => `${n} accounts get new numbers: ${name} and the ${n - 1} under it, in chart order.${scrolls ? ' Scroll to see them all.' : ''}`,
  colAccount: 'Account',
  colNow: 'Now',
  colAfter: 'After the move',
  changed: 'Changed',
  keep: 'Its name, tax treatment, balance and entries stay as they are; reports and registers follow it. A printout or export from before the move shows the old number, and the old number may later go to a new account.',
  loading: 'Getting the new numbers…',
  cancel: 'Cancel',
  close: 'Close',
  save: 'Move account',
  saving: 'Moving…',
  hintChoose: 'Choose where it goes.',
  hintOther: 'Choose another place.',
  moved: (name: string, n: number, parent: string, number: string) =>
    n === 0
      ? `Moved ${name} under ${parent}. Its number is now ${number}.`
      : `Moved ${name} and the ${n} account${n === 1 ? '' : 's'} under it under ${parent}. Its number is now ${number}; the accounts under it follow.`,
  /** The menu's reasons when Move can't be used. */
  nowhere: (where: string, kept: string[]) =>
    kept.length === 0
      ? `There’s nowhere else for it in ${where}. Add an account there to move it under.`
      : `There’s nowhere else for it in ${where}: ${joinAnd(kept)} ${kept.length === 1 ? 'is' : 'are'} kept by the books. Add an account there to move it under.`,
  menuTooMany: (n: number) => `It has ${n} accounts under it, and one move takes at most 500. Move some of them elsewhere first.`,
  addDeep: 'Its number is as long as the chart allows, so no account can go under it.',
} as const;

export function joinAnd(xs: readonly string[]): string {
  if (xs.length <= 1) return xs[0] ?? '';
  return `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
}

/** What a dimmed place in the picker says (spec "Why a place is left out of the picker"). */
export type ReasonContext = {
  /** The account being moved. */
  name: string;
  cls: string;
  /** Its tax treatment's name and its group's number, for a category. */
  treatment: string;
  groupNumber: string;
};
export type PlaceFacts = { name: string; cls: string; custodialType: string | null; systemKey: string | null; clash: { name: string; number: string } | null };

export const SELF_REASON = 'The account you’re moving.';

export function reasonText(reason: string, place: PlaceFacts, c: ReasonContext): string {
  switch (reason) {
    case 'cycle':
      return 'Under the account you’re moving. An account can’t go under itself or one of its own accounts.';
    case 'wrong_class':
      return `${(CLASS_WORDS[place.cls] ?? CLASS_WORDS.asset!).a}. ${(CLASS_WORDS[c.cls] ?? CLASS_WORDS.asset!).a} stays in ${(CLASS_WORDS[c.cls] ?? CLASS_WORDS.asset!).home}.`;
    case 'bad_tag':
      return `In another group: ${c.name}’s tax treatment, ${c.treatment}, belongs to ${c.groupNumber}. To change the treatment, add a new account there and move the entries with Correct entry.`;
    case 'custodial': {
      const t = place.custodialType ?? 'checking';
      return `${CUSTODIAL_KIND[t] ?? 'A bank account'}: what sits under it comes from ${CUSTODIAL_SOURCE[t] ?? 'its bank'}, so nothing is moved under it.`;
    }
    case 'kept':
      // Expenses' groups take accounts, so only what sits directly under it is refused (DESIGN @ 047cf1e9b).
      return `Kept by the books for ${(place.systemKey && KEPT_FOR[place.systemKey]) || 'their own entries'}, so nothing goes under it${place.systemKey === 'expenses' ? ' directly' : ''}.`;
    case 'legacy':
      return 'Kept as it was from before the groups, so nothing new goes under it.';
    case 'inactive':
      return `Inactive. An active account can’t go under an inactive one; make ${place.name} active first.`;
    case 'contra_parent':
      return `A contra account: only contra accounts go under it, and ${c.name} isn’t one.`;
    case 'duplicate':
      return place.clash
        ? `Already has an account named ${place.clash.name} (${place.clash.number}). Rename one of them first, or choose another place.`
        : `Already has an account named ${c.name}. Rename one of them first, or choose another place.`;
    case 'same_parent':
      return 'Where it is now.';
    default:
      return '';
  }
}

/** The Allocation notice (spec "The Allocation notice"): the bold first sentence, then the rest. */
export function allocationNotice(nature: { from: string | null; to: string | null }, name: string, under: number): { lead: string; rest: string } {
  const who = under === 0 ? name : `${name} and the ${under} account${under === 1 ? '' : 's'} under it`;
  const type = (k: string | null) => (k ? (NATURE_NAMES[k] ?? k) : '');
  const lead =
    nature.from && nature.to
      ? `Allocation will count ${who} as ${type(nature.to)} instead of ${type(nature.from)}, for past dates too.`
      : nature.to
        ? `Allocation will start counting ${who} as ${type(nature.to)}, for past dates too.`
        : `Allocation will stop counting ${who}, for past dates too: it is counted as ${type(nature.from)} now.`;
  let rest =
    'Allocation reads where each account sits now. Posted entries, balances and net worth don’t change. If the investment itself changed (you sold one kind and bought another), record that as a journal entry, not as a move.';
  if (nature.to === 'fixed_income' || nature.to === 'marketable') rest += ` Accounts under ${type(nature.to)} take no journal entries by hand, so it takes none from now on; the entries it has stay.`;
  return { lead, rest };
}

/** What a refusal note says: in New numbers when the preview answers the code, at the top of the dialog on Save. */
export type RefusalWords = { lead: string; text: string };
export type RefusalContext = { name: string; place: string; entity: string; treatment: string; group: string; under: number; depth: number; newNumber: string };

export function previewRefusal(code: string, c: RefusalContext): RefusalWords {
  switch (code) {
    case 'duplicate':
      return { lead: 'Can’t go here: the name is taken.', text: `${c.place} already has an account named ${c.name}. Rename one of them first, or choose another place.` };
    case 'bad_parent':
      return { lead: 'Can’t go here.', text: `${c.place} can’t hold accounts that are moved. Choose another place.` };
    case 'cycle':
      return { lead: 'Can’t go here.', text: `${c.place} is under ${c.name}, and an account can’t go under itself or one of its own accounts.` };
    case 'contra_parent':
      return { lead: 'Can’t go here.', text: `${c.place} is a contra account, and only contra accounts go under it.` };
    case 'too_deep':
      return { lead: 'Can’t go here: too deep.', text: `${c.name} has ${levels(c.depth)} of accounts under it, so here the lowest would need a number longer than the chart allows. Choose a place higher up.` };
    case 'range_full':
      return { lead: 'Can’t go here: no numbers left.', text: `${c.place} has used every number it has for accounts under it. Move it under one of its accounts instead.` };
    case 'move_too_large':
      return { lead: 'Can’t move it: too many accounts.', text: `It has ${c.under} accounts under it, and one move takes at most 500. Move some of them elsewhere first.` };
    case 'same_parent':
      return { lead: 'Can’t go here.', text: `It’s already under ${c.place}.` };
    default:
      return saveRefusal(code, c);
  }
}

export function saveRefusal(code: string, c: RefusalContext): RefusalWords {
  const not = 'Not moved.';
  switch (code) {
    case 'preview_stale':
      return { lead: 'Not moved: the numbers changed.', text: `The chart changed after this opened, so ${c.name} would now be ${c.newNumber}. Check the new number below and choose Move account again.` };
    case 'busy':
      return { lead: not, text: `Someone else was changing ${c.entity}’s chart at the same moment. Nothing changed. Choose Move account to try again.` };
    case 'duplicate':
      return { lead: not, text: `${c.place} now has an account named ${c.name}, and two accounts under one parent can’t share a name. Nothing changed. Rename one of them, then move it again.` };
    case 'bad_parent':
      return { lead: not, text: `${c.place} can no longer take ${c.name}; it may have been made inactive. Nothing changed. Choose another place.` };
    case 'cycle':
      return { lead: not, text: `${c.place} was moved under ${c.name} after this opened, and an account can’t go under itself or one of its own accounts. Nothing changed. Choose another place.` };
    case 'contra_parent':
      return { lead: not, text: `${c.place} was made a contra account after this opened, and only contra accounts go under a contra account. Nothing changed. Choose another place.` };
    case 'too_deep':
      return { lead: not, text: `The accounts under ${c.name} changed after this opened, and in its new place the lowest one would need a number longer than the chart allows. Nothing changed. Choose a place higher up.` };
    case 'range_full':
      return { lead: not, text: `${c.place} has no free number left now. Nothing changed. Move it under one of its accounts instead.` };
    case 'move_too_large':
      return { lead: not, text: `${c.name} now has more than 500 accounts with it, and one move takes at most 500. Nothing changed. Move some of the accounts under it elsewhere first.` };
    case 'same_parent':
      return { lead: not, text: `${c.name} is already under ${c.place}: someone moved it there after this opened. Nothing changed.` };
    case 'not_found':
      return { lead: not, text: `${c.name} or ${c.place} is no longer in the chart, or you’re no longer a manager in ${c.entity}. Nothing changed. Close to see the chart as it is now.` };
    case 'not_editable':
      return { lead: not, text: `${c.name}, or an account under it, is kept by the books or belongs to a bank, brokerage or card account, so it can’t be moved. Nothing changed.` };
    case 'wrong_class':
      return { lead: not, text: `${c.place} is not in the same class as ${c.name}, so it can’t hold it. Nothing changed. Choose another place.` };
    case 'bad_tag':
      return { lead: not, text: `${c.name}’s tax treatment, ${c.treatment}, belongs to ${c.group}, and ${c.place} is not in that group. Nothing changed. Choose a place in that group.` };
    case 'rate_limited':
      return { lead: not, text: 'Too many requests in the last minute. Wait a minute, then try again.' };
    case 'no_answer':
      return { lead: 'No answer.', text: 'The server didn’t answer, so we can’t tell whether it was moved. Close to see the chart as it is now.' };
    default:
      return { lead: not, text: 'Something went wrong on our side, and nothing changed. Close and try again.' };
  }
}

/** After a Save refusal: Move again (preview_stale, busy, the rate limit) or Close only, the chart read again when it closes. */
export const saveAgain = (code: string): boolean => code === 'preview_stale' || code === 'busy' || code === 'rate_limited';
