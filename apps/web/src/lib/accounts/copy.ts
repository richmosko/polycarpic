// Every word on the category screens, from DESIGN spec § Categories and tax treatments (styled-screens/categories.html). Pure; straight quotes as the spec writes them.

export const TAG_NAMES: Record<string, string> = {
  ordinary_income: 'Ordinary income',
  interest: 'Taxable interest',
  tax_exempt_interest: 'Tax-exempt interest',
  ordinary_dividend: 'Ordinary dividends',
  qualified_dividend: 'Qualified dividends',
  st_gain: 'Short-term capital gain or loss',
  lt_gain: 'Long-term capital gain or loss',
  section_1256: 'Section 1256 contracts (60/40)',
  bond_discount: 'Bond discount accretion',
  bond_premium: 'Bond premium amortization',
  not_taxable: 'Not taxable',
  investment_interest: 'Investment interest expense',
  investment_expense: 'Investment expenses',
  rental_expense: 'Rental expenses',
  business_expense: 'Business expenses',
  charitable: 'Charitable contributions',
  mortgage_interest: 'Home mortgage interest',
  state_local_tax: 'State and local taxes (SALT)',
  medical: 'Medical and dental expenses',
  not_deductible: 'Not deductible',
};

export const TAG_GLOSS: Record<string, string> = {
  ordinary_income: 'Taxed at your regular income tax rates: wages, self-employment income, rent received and most other income.',
  interest: 'Interest from bank accounts, CDs, and Treasury and corporate bonds.',
  tax_exempt_interest: 'Interest from municipal bonds. Reported on the return, but not taxed federally.',
  ordinary_dividend: 'Dividends taxed at your regular rates, also called non-qualified dividends.',
  qualified_dividend: 'Dividends that meet the holding-period rules, taxed at the lower long-term capital gain rates.',
  st_gain: 'From selling an asset held one year or less. Taxed at your regular rates.',
  lt_gain: 'From selling an asset held more than one year. Taxed at the lower capital gain rates.',
  section_1256: 'Regulated futures and broad-based index options, valued at market at year end: 60% is taxed as long-term and 40% as short-term, however long they were held.',
  bond_discount: "The part of a bond’s discount, original issue or market discount, that counts as interest this year.",
  bond_premium: "The part of the premium paid above a taxable bond’s face value that is used up this year. It reduces the bond’s taxable interest.",
  not_taxable: "Money in that isn’t income for tax: gifts and inheritances received, loan proceeds, a federal tax refund.",
  investment_interest: 'Interest on money borrowed to buy investments, such as margin interest. Deductible up to your net investment income if you itemize.',
  investment_expense: 'Advisory, management and custody fees and other costs of earning investment income. Whether they are deductible depends on the tax year.',
  rental_expense: 'Costs of a rental property: repairs, insurance, management, and its property tax and mortgage interest. They offset the rent it earns.',
  business_expense: 'Ordinary and necessary costs of a business you run yourself. They offset its income.',
  charitable: 'Gifts to qualified charities. Deductible if you itemize, within limits.',
  mortgage_interest: 'Interest on a loan secured by your main or second home. Deductible if you itemize, within limits.',
  state_local_tax: 'Property tax on your home and other state and local taxes you pay. Deductible if you itemize, up to a yearly cap.',
  medical: 'Care, prescriptions and health insurance you pay for yourself. Deductible if you itemize, above a share of your income.',
  not_deductible: 'Everyday living costs. They never reduce your tax.',
};

/** The four groups: fixed names and numbers (spec "The four groups"). */
export const GROUP_NAMES: Record<string, string> = {
  income: '4000 Income',
  investment_expense: '5000 Investment and income-producing expenses',
  deductible_expense: '6000 Deductible personal and itemized expenses',
  living_expense: '7000 Non-deductible living expenses',
};

/** A code the server sends that this build does not know is shown as stored: never an invented name. */
export const tagName = (code: string | null): string | null => (code === null ? null : (TAG_NAMES[code] ?? code));
export const tagGloss = (code: string): string => TAG_GLOSS[code] ?? '';

export const CAT_COPY = {
  pageLine: (entity: string) => `Every account in ${entity}’s books, in number order. Categories are the income and expense accounts: each has a tax treatment, and a manager or owner adds and renames them. Assets, liabilities and equity can’t be added or renamed here yet; bank, brokerage and card accounts are added on `,
  pageLink: 'Custodial Accounts',
  add: 'Add category',
  rename: (label: string) => `Rename ${label}`,
  empty: (entity: string) => `Every account in ${entity}’s books, in number order. Its categories, the income and expense accounts transactions are sorted into, start empty: add them under the four groups.`,
  emptyGroup: 'No categories yet. Add one to sort transactions into it.',
  emptyGroupViewer: 'No categories yet. A manager or owner adds them.',
  viewer: (entity: string) => `You can view ${entity}’s chart of accounts. A manager or owner adds and renames its categories.`,
  loading: 'Loading categories',
  lockedGains: "Kept up by the books from your lot sales; it can’t be renamed.",
  lockedLegacy: "Holds expenses posted before categories existed. Nothing new posts here, and it can’t be renamed.",
  disclosure: 'What each tax treatment means',
  disclosureIntro: 'Each category carries one tax treatment, chosen from the list for its group. It says how a tax return treats the money, and Tax reads it to estimate what you owe.',
  addTitle: 'Add a category',
  addSub: (entity: string) => `In ${entity}’s books. Every member sees it.`,
  nameLabel: 'Name',
  nameEmpty: 'Enter a name for the category.',
  nameLong: 'Use 120 characters or fewer.',
  nameChars: 'Use letters, numbers, spaces and punctuation only. This name has a hidden character in it.',
  nameTaken: (num: string, name: string, pNum: string, pName: string) => `${num} ${name} is already under ${pNum} ${pName}. Choose another name.`,
  underLabel: 'Under',
  underHelp: 'One of the four groups, or a category in them.',
  noMatch: (q: string) => `Nothing matches “${q}”. Search by a category’s name.`,
  taxLocked: "Can’t be changed once added.",
  taxLockedRest: ' The name can. If it turns out wrong, add a new category with the right treatment and use that from then on; past transactions move with Correct entry on Transactions.',
  taxFits: (group: string) => `The treatments that fit ${group}.`,
  taxStart: "Its parent’s is chosen to start.",
  taxOnly: (group: string) => `The only treatment for ${group}.`,
  taxChoose: 'Choose a tax treatment to add it.',
  numberLine: (parent: string) => `Given when you add it: the next free number under ${parent}.`,
  submit: 'Add category',
  saving: 'Adding…',
  cancel: 'Cancel',
  notAdded: 'Not added.',
  rangeFull: (p: string) => `${p} has no numbers left. Add the category under one of its categories instead.`,
  badParent: "That place can’t hold a category. Choose a group or a category in one.",
  badTag: (group: string) => `That tax treatment doesn’t fit ${group}. Choose one from the list.`,
  forbidden: (entity: string) => `You’re no longer a manager in ${entity}, so nothing was saved. An owner can tell you why.`,
  added: (num: string, name: string, parent: string) => `Added ${num} ${name} under ${parent}`,
  renameTitle: 'Rename category',
  renameHelp: 'The new name shows everywhere this category does, posted transactions included.',
  renameSubmit: 'Save name',
  taxReadOnly: (tag: string) => `Tax treatment: ${tag} · can’t be changed`,
  close: 'Close',
} as const;

export const BANK_COPY = {
  line: (entity: string) =>
    `Banks send their own category with many transactions. Map a bank’s category to one of ${entity}’s categories, and For review suggests that category for its transactions, naming the bank’s category as the source. A rule for the payee comes first.`,
  colBank: "The bank’s category",
  colWaiting: 'In For review',
  colSuggest: 'Suggest this category',
  from: (provider: string) => `from ${provider}`,
  waiting: (n: number) => (n === 0 ? 'None waiting' : `${n} waiting`),
  notMapped: 'Not mapped',
  notMappedOption: 'Not mapped: suggest nothing',
  saved: 'Saved',
  /** A save that failed for any reason but `stale` and the cap; `was` is the row’s saved "<number> <name>", or "nothing". */
  failedNoAnswer: (was: string) => `Not saved. The server didn’t answer, so this row still suggests ${was}. Choose again to retry.`,
  /** 422 bad_account: `tried` is the "<number> <name>" the person chose; `was` as for the other failures. */
  badAccount: (tried: string, was: string) => `Not saved. ${tried} can’t be used as a category, so this row still suggests ${was}. Choose another category.`,
  failedError: (was: string) => `Not saved. Something went wrong on our side, so this row still suggests ${was}. Choose again, and reload the page if it happens again.`,
  stale: 'Changed by someone else a moment ago; this is theirs. Choose again to replace it.',
  cap: (entity: string) => `${entity} has 500 mappings, the most it can hold. Set one you no longer need to Not mapped first.`,
  foot: 'A change applies to transactions waiting in For review that have no rule and no account you chose, and to every import after it. Posted transactions keep their category.',
  viewer: (entity: string) => `You can view how ${entity} maps the bank’s categories. A manager or owner changes it.`,
  emptyTitle: 'No bank categories yet',
  emptyBody: 'They appear here once an import brings in a transaction the bank has categorized. Connections are on ',
  emptyLink: 'Custodial Accounts › Connections',
} as const;

export const PICKER_COPY = { search: 'Search by name', placeholder: 'Choose a category…' } as const;
