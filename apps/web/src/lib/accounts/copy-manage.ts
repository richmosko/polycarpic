// The words of the held-at question, the actions menu, Remove and Make inactive (DESIGN spec § Accounts added by hand; chart-of-accounts.html). Pure.

/** The nature classes' names as the chart shows them (the four parents 1100 to 1400); Allocation's own words. */
export const NATURE_NAMES: Record<string, string> = {
  cash: 'Cash and cash equivalents',
  fixed_income: 'Fixed income securities',
  marketable: 'Marketable securities',
  alternative: 'Alternative investment assets',
};

export const HELD_COPY = {
  question: 'Is it held at a bank, brokerage or other financial institution?',
  yes: 'Yes',
  yesBody:
    'A checking, savings, brokerage, crypto exchange or credit card account that an institution holds. It gets a card on Custodial Accounts, its type decides where it sits in the chart, and you enter its transactions by hand until a connection’s account imports into it.',
  no: 'No',
  noBody:
    'Cash on hand, a crypto wallet you hold yourself, a home, a vehicle, a loan or mortgage, money owed to or by you, equity, or an income or expense account. You choose where it sits. It can’t be linked to a connection later.',
  loanLead: 'A loan or mortgage is No, even from a bank or lender.',
  loanRest: ' There is no loan type for a connection to import into. Add it under 2000 Liabilities.',
  cardHelp: 'A card from an issuer is Yes, even if you will enter it by hand.',
  walletHelp: 'A crypto wallet you hold yourself is No; an exchange such as Coinbase is Yes.',
  next: 'Next: its name, institution, type and last 4. Polycarpic places its accounts in the chart. It is ready for entries by hand as soon as it is added, with or without a feed.',
  choose: 'Choose Yes or No to go on.',
  continue: 'Continue',
} as const;

/** Where a custodial dialog opened from the chart says what the account type does (§ Yes). */
export const TYPE_HELP = {
  oneBrokerage: 'Only a brokerage from here. Its cash sits under 1100 Cash and cash equivalents, and its securities get their account under 1200 or 1300 when it first holds some.',
  crypto: 'Only a crypto exchange from here, such as Coinbase. A crypto wallet you hold yourself is No: add it under 1400 Alternative investment assets.',
  card: 'Only a credit card from here: money owed, under 2100 Credit cards. A loan or a mortgage is added under 2000 Liabilities instead.',
} as const;

/** The Account type help of the custodial dialog reached from the chart where no row-specific line applies (it offers no tax authority type). */
export const TYPE_HELP_GENERAL = {
  page: 'Sets where it sits in the General Ledger. A credit card is money owed.',
  row: 'Sets where it sits in the General Ledger.',
} as const;

export const COUNTS_COPY = {
  allocation: (name: string) => `Counts in Allocation as ${name}.`,
  outside: 'Outside Allocation, which shows cash and investments only. A home, a vehicle or money owed to you goes here.',
  liability: 'Money owed: a loan, a mortgage or a bill to pay.',
  equity: 'The owners’ stake: what they put in and take out.',
} as const;

export const MENU_COPY = {
  trigger: (label: string) => `Actions for ${label}`,
  tooltip: 'Actions',
  addUnder: 'Add account under it',
  edit: 'Edit',
  makeInactive: 'Make inactive',
  makeActive: 'Make active',
  remove: 'Remove',
  removeChildren: 'Accounts sit under it. Remove them first.',
  removeUsed: 'It has been used: by entries, a transaction in For review, a rule or a bank’s category. Make it inactive instead.',
  removeUsedInactive: 'It has been used, so it stays in the books.',
  inactiveChildren: 'Accounts under it are active. Make them inactive first.',
  inactiveBalance: 'It holds a balance. It can be made inactive at zero.',
  activeParent: 'The account above it is inactive. Make that one active first.',
} as const;

export const REMOVE_COPY = {
  title: (label: string) => `Remove ${label}?`,
  body: 'Nothing has used it. Removing it takes it out of the chart for good; to put it back, add it again.',
  submit: 'Remove',
  saving: 'Removing…',
  done: (label: string) => `Removed ${label}`,
  notRemoved: 'Not removed',
  inUse: (label: string) => `${label} was used after this page loaded, by an entry, a transaction in For review, a rule or a bank’s category. An account that has been used stays in the books; you can make it inactive instead.`,
  hasChildren: (label: string) => `An account was added under ${label} after this page loaded. Remove that account first.`,
  notEditable: 'This account is kept by the books or belongs to a custodial account, so it can’t be removed.',
  forbidden: (entity: string) => `You’re no longer a manager in ${entity}, so nothing was changed. An owner can tell you why.`,
  failed: 'Something went wrong on our side, so nothing was changed. Try again.',
} as const;

export const INACTIVE_COPY = {
  title: (label: string) => `Make ${label} inactive?`,
  body: 'An inactive account stays in the chart, its register, reports and exports, with its past entries unchanged. It leaves the lists you choose accounts from and takes no new entries. You can make it active again at any time.',
  rules: 'A rule or a bank’s category that points to it suggests nothing while it is inactive, and a transaction in For review that uses it needs another account before it posts.',
  submit: 'Make inactive',
  saving: 'Saving…',
  done: (label: string) => `${label} is inactive. It’s out of the account lists and takes no new entries.`,
  notMade: 'Not made inactive',
  hasBalance: (label: string) => `${label} holds a balance now. An asset, liability or equity account can be made inactive only when its balance is zero.`,
  hasChildren: (label: string) => `${label} has active accounts under it now. Make them inactive first.`,
  notEditable: 'This account is kept by the books or belongs to a custodial account, so it can’t be made inactive.',
  forbidden: (entity: string) => `You’re no longer a manager in ${entity}, so nothing was changed. An owner can tell you why.`,
  failed: 'Something went wrong on our side, so nothing was changed. Try again.',
  badge: 'Inactive',
  badgeTip: 'Takes no new entries and is left out of the account lists. It stays in reports, its register and exports.',
  active: (label: string) => `${label} is active again.`,
  activeRefused: (entity: string) => `You’re no longer a manager in ${entity}. An owner can tell you why.`,
  activeRefusedLead: 'Not changed.',
  activeFailed: 'Not changed. Something went wrong on our side. Try again.',
  /** POLY-190 C9: the account above was made inactive after the page loaded. */
  activeParentLead: 'Not made active',
  activeParent: (label: string) => `The account above ${label} was made inactive after this page loaded. Make that one active first.`,
} as const;

export const CUSTODIAL_ADDED = (name: string, parent: string) => `Added ${name} under ${parent}. Its card is on Custodial Accounts; it takes entries by hand until a feed is linked.`;
