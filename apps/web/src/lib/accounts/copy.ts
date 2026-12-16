// Every word on the category screens, from DESIGN spec § Categories and tax treatments (styled-screens/categories.html). Pure; straight quotes as the spec writes them.
import { reservedNameKey } from '@poly/ledger/chart';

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
  // POLY-209: the 17 tags the Trust and Corporation templates use (template-rows.md @ f78bc359, the product-manager's list).
  fiduciary_fee: 'Fiduciary fees',
  professional_fees: 'Professional fees',
  cost_of_goods: 'Cost of goods sold',
  compensation: 'Salaries and wages',
  officer_compensation: 'Compensation of officers',
  repairs_expense: 'Repairs and maintenance',
  bad_debt: 'Bad debts',
  rent_expense: 'Rent',
  taxes_licenses: 'Taxes and licenses',
  business_interest: 'Business interest',
  depreciation: 'Depreciation',
  amortization: 'Amortization',
  advertising: 'Advertising',
  employee_benefits: 'Employee benefit programs',
  pension_plan: 'Pension and profit-sharing plans',
  meals_50: 'Meals (50%)',
  section_1231: 'Section 1231 gain',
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
  fiduciary_fee: 'What a trust pays its trustee or other fiduciary to administer it; deductible only for the part that would not arise if an individual owned the property.',
  professional_fees: 'Fees to lawyers, accountants and tax preparers; for a trust, those for the trust’s own tax returns and administration are the deductible ones.',
  cost_of_goods: 'What it cost to buy or make the goods you sold: opening inventory, purchases, direct labor and other direct costs.',
  compensation: 'Pay to employees other than officers, before employment credits.',
  officer_compensation: 'Pay to the corporation’s officers; reported with Form 1125-E.',
  repairs_expense: 'Costs of keeping business property in working order, not of improving it.',
  bad_debt: 'Money owed to the business that it has written off as uncollectable.',
  rent_expense: 'Rent paid for business property.',
  taxes_licenses: 'Payroll, franchise and other business taxes and license fees; not federal income tax.',
  business_interest: 'Interest on money the business borrowed for its operations; limits can apply.',
  depreciation: 'The yearly share of the cost of equipment and buildings the business is allowed to deduct.',
  amortization: 'The yearly share of the cost of intangible assets, such as acquired goodwill, written off over time; entered through Form 4562.',
  advertising: 'Costs of promoting the business.',
  employee_benefits: 'Health insurance and similar programs for employees, apart from pension plans.',
  pension_plan: 'Contributions the business makes to employees’ retirement plans.',
  meals_50: 'Business meals, where only part of the cost is deductible (generally half).',
  section_1231: 'Gain on selling property used in the business, such as equipment or a building held over a year; reported on Form 4797.',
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

export const ACCT_COPY = {
  pageLine: (entity: string) => `Every account in ${entity}’s books, in number order, with its balance. Open an account to see its register. A manager or owner adds an account anywhere in it, and moves one with Move in its menu. Each income and expense account carries a tax treatment; a bank, brokerage or card account also has a card on `,
  pageLink: 'Custodial Accounts',
  add: 'Add account',
  addUnder: (label: string) => `Add an account under ${label}`,
  empty: (entity: string) => `Every account in ${entity}’s books, in number order. A manager or owner adds an account anywhere in it. Its income and expense accounts, which transactions are sorted into, start empty: add them under the four groups.`,
  emptyGroup: 'No accounts yet. Add one to sort transactions into it.',
  emptyGroupViewer: 'No accounts yet. A manager or owner adds them.',
  viewer: (entity: string) => `You can view ${entity}’s chart of accounts. A manager or owner adds, moves and changes its accounts.`,
  loading: 'Loading accounts',
  lockedGains: "Kept up by the books from your lot sales; it can’t be renamed.",
  lockedLegacy: "Holds expenses posted before the expense accounts existed. Nothing new posts here, and it can’t be renamed.",
  disclosure: 'What each tax treatment means',
  disclosureIntro: 'Each income and expense account carries one tax treatment, chosen from the list for its group. It says how a tax return treats the money, and Tax reads it to estimate what you owe.',
  addTitle: 'Add an account',
  addSub: (entity: string) => `In ${entity}’s books. Every member sees it.`,
  nameLabel: 'Name',
  nameEmpty: 'Enter a name for the account.',
  nameLong: 'Use 120 characters or fewer.',
  nameChars: 'Use letters, numbers, spaces and punctuation only. This name has a hidden character in it.',
  /** 422 reserved_name (POLY-212): the page names which of the two by the shared key; "That name" when it can't tell. */
  nameReserved: (typed: string) => {
    const key = reservedNameKey(typed);
    return key === 'retained earnings' ? 'Retained earnings is worked out from the books, so no account can have that name. Choose another name.'
      : key === 'net income' ? 'Net income is worked out from the books, so no account can have that name. Choose another name.'
        : 'That name is worked out from the books, so no account can have it. Choose another name.';
  },
  nameTaken: (num: string, name: string, pNum: string, pName: string) => `${num} ${name} is already under ${pNum} ${pName}. Choose another name.`,
  underLabel: 'Under',
  underPlaceholder: 'Choose where it goes…',
  underChoose: 'Choose where it goes to add it.',
  underHelp: 'Where it sits in the chart. It takes its class from the account it’s under.',
  pickerLabel: 'Search accounts',
  noMatch: (q: string) => `Nothing matches “${q}”. Search by an account’s name.`,
  taxLabel: 'Tax treatment',
  taxWords: 'An income or expense account is what Transactions calls a category.',
  taxLocked: "Can’t be changed once added.",
  taxLockedRest: ' The name can. If it turns out wrong, add a new account with the right treatment and use that from then on; past transactions move with Correct entry on Transactions.',
  taxFits: (group: string) => `The treatments that fit ${group}.`,
  taxStart: "Its parent’s is chosen to start.",
  taxOnly: (group: string) => `The only treatment for ${group}.`,
  taxChoose: 'Choose a tax treatment to add it.',
  numberLabel: 'Number',
  numberLine: (parent: string) => `Given when you add it: the next free number under ${parent}.`,
  numberZero: ' It starts at a zero balance.',
  submit: 'Add account',
  saving: 'Adding…',
  cancel: 'Cancel',
  notAdded: 'Not added.',
  /** POLY-212 §7 (account-move.html, add-too-deep): the parent was moved deeper after Add opened. */
  tooDeep: (p: string) => `${p} was moved after this opened, and an account under it would now need a number longer than the chart allows. Choose a place higher up.`,
  rangeFull: (p: string) => `${p} has no numbers left. Add the account under one of its accounts instead.`,
  badParent: "That place can’t hold an account. Choose another.",
  badTag: (group: string) => `That tax treatment doesn’t fit ${group}. Choose one from the list.`,
  forbidden: (entity: string) => `You’re no longer a manager in ${entity}, so nothing was saved. An owner can tell you why.`,
  added: (num: string, name: string, parent: string) => `Added ${num} ${name} under ${parent}`,
  renameHelp: 'The new name shows everywhere this account does, posted entries included.',
  notRenamed: 'Not renamed.',
  notEditableRename: 'This account is kept by the books or belongs to a custodial account, so it can’t be renamed here.',
  taxReadOnly: (tag: string) => `Tax treatment: ${tag} · can’t be changed`,
  close: 'Close',
} as const;

export const BANK_COPY = {
  line: (entity: string) =>
    `Banks send their own category with many transactions. Map a bank’s category to one of ${entity}’s categories, and For review suggests that category for its transactions, naming the bank’s category as the source. A rule for the payee comes first. A category is an income or expense account in the General Ledger.`,
  loading: 'Loading categories',
  inactive: 'is inactive, so this suggests nothing. Choose another category, or make it active on the ',
  inactiveLink: 'Chart of accounts',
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

export const PICKER_COPY = {
  search: 'Search by name or number',
  placeholder: 'Choose a category…',
  /** The grouped picker (DESIGN § Chart templates, "The picker, grouped"). */
  balanceLine: (n: number) => `Assets and Liabilities: ${n === 1 ? '1 account' : `${n} accounts`}, `,
  balanceShow: 'show',
  /** The closed disclosure under a picker that leaves accounts out. */
  why: 'Why some accounts aren’t listed',
  none: (q: string) => `No account matches “${q}”.`,
} as const;

type Cls = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
type Side = 'debit' | 'credit';

/** The class a contra account offsets, as its texts name it (POLY-215 ruling §5). */
export const CLASS_NAMES: Record<Cls, string> = { asset: 'Assets', liability: 'Liabilities', equity: 'Equity', income: 'Income', expense: 'Expenses' };
export const CLASS_POSSESSIVE: Record<Cls, string> = { asset: 'Assets’', liability: 'Liabilities’', equity: 'Equity’s', income: 'Income’s', expense: 'Expenses’' };
const EXAMPLES: Record<Cls, string> = {
  asset: 'accumulated depreciation',
  liability: 'a discount on a loan',
  equity: 'owner draws',
  income: 'sales returns and discounts given',
  expense: 'reimbursements and purchase discounts',
};
/** A class's own side: debit for assets and expenses, credit for the rest. Only for what the switch would make of a new account; a stored account's side is read, never derived. */
export const classSide = (cls: Cls): Side => (cls === 'asset' || cls === 'expense' ? 'debit' : 'credit');
const flip = (s: Side): Side => (s === 'debit' ? 'credit' : 'debit');

/** Every word of the contra switch, its badge and Edit account (POLY-215 ruling §5; DESIGN § Contra accounts). */
export const CONTRA_COPY = {
  label: 'Contra account',
  term: '· offsets its class',
  help: (cls: Cls) => `Its balance reduces ${CLASS_NAMES[cls]} instead of adding to it, so its normal balance is the opposite side. For ${EXAMPLES[cls]} and the like.`,
  /** The side the switch gives an account of this class. */
  side: (cls: Cls, on: boolean): Side => (on ? flip(classSide(cls)) : classSide(cls)),
  /** What follows "Normal balance Dr|Cr" under the switch. */
  sideLine: (cls: Cls, on: boolean) =>
    on
      ? ` · the opposite of ${CLASS_NAMES[cls]}. A ${flip(classSide(cls))} raises it, and its balance comes off ${CLASS_POSSESSIVE[cls]} total.`
      : ` · like every ${CLASS_NAMES[cls]} account. A ${classSide(cls)} raises it.`,
  before: 'Choose Under first. The class it offsets comes from the account it’s under.',
  underContraLead: (number: string) => `On, because ${number} is a contra account.`,
  underContraRest: ' An account under a contra account offsets the same class, so it is one too.',
  badge: (side: Side) => `Contra · ${side === 'debit' ? 'Dr' : 'Cr'}`,
  tip: (side: Side, cls: Cls) => `Contra account: normal balance ${side}, the opposite of ${CLASS_NAMES[cls]}`,
  glossLead: 'A ',
  glossTerm: 'contra account',
  glossRest: ' takes the opposite side of its class, so its balance comes off the class’s total. Its line says what happens to its own balance: “Accumulated depreciation, which offsets Assets, goes up by $500.00.”',
  editMenu: 'Edit',
  editTitle: 'Edit account',
  save: 'Save',
  saving: 'Saving…',
  lockedEntriesLead: 'Can’t be changed: it has entries.',
  lockedEntriesRest: ' The name can. If it’s wrong, add a new account with the right setting and move the entries to it with Correct entry.',
  lockedChildrenLead: 'Can’t be changed: it has accounts under it.',
  lockedChildrenRest: ' The name can.',
  refusedLead: 'Not saved.',
  /** The toast after Save (DESIGN § Contra accounts, Edit account's texts). `name` is the name after Save; `contra` is set when the switch changed. */
  saved: (number: string, name: string, renamed: boolean, contra: boolean | null) =>
    renamed
      ? `Renamed ${number} to ${name}${contra === null ? '' : contra ? '. It is now a contra account.' : '. It is no longer a contra account.'}`
      : `${number} ${name} ${contra ? 'is now a contra account.' : 'is no longer a contra account.'}`,
  refusedParent: (number: string, name: string, parentNumber: string, parentName: string) =>
    `${number} ${name} is under ${parentNumber} ${parentName}, a contra account, so it must be one too, and nothing was saved.`,
  refusedEntries: (number: string, name: string) => `${number} ${name} got its first entry after this opened, so it can’t change to or from contra now and nothing was saved. The name wasn’t saved either; close and rename it again.`,
  refusedChildren: (number: string, name: string) => `${number} ${name} got an account under it after this opened, so it can’t change to or from contra now and nothing was saved. The name wasn’t saved either; close and rename it again.`,
} as const;

/** Find and the disclosures on every chart (DESIGN § Chart templates, "Long lists, on every chart"). */
export const FIND_COPY = {
  label: 'Find an account by name or number',
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  expand: 'Expand',
  collapse: 'Collapse',
  count: (n: number) => (n === 1 ? '1 account' : `${n} accounts`),
  matches: (n: number, q: string) => (n === 1 ? `1 account matches “${q}”. The accounts it sits under are shown, dimmed.` : `${n} accounts match “${q}”. The accounts they sit under are shown, dimmed.`),
  noneLead: (q: string) => `No account matches “${q}”. `,
  noneClear: 'Clear the search',
  noneRest: ' to see every account, or add one.',
  /** In Preview nothing can be added (spec @ 4fa905c4). */
  noneRestPreview: ' to see every account.',
  tableFiltered: (entity: string) => `${entity}’s chart of accounts, filtered`,
} as const;
