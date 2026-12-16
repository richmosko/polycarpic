// The General Ledger screens' words (DESIGN § General Ledger: tree & register, § Treemap prototype). Every name and bank text is put in as text.

export const CHART_COPY = {
  balance: 'Balance',
  asOfLead: 'Balances as of ',
  asOfMid: '. Income and expense accounts show ',
  ytd: 'year to date',
  asOfTail: (range: string) => `, ${range}. Retained earnings and Net income are computed from them, so Assets equal Liabilities plus Equity.`,
  emptyLead: 'Nothing posted yet.',
  emptyMid: ' Every balance reads $0.00 until an entry posts: a bank transaction posted from ',
  emptyLink: 'Transactions › For review',
  emptyOr: ', or a ',
  emptyEntry: 'New journal entry',
  less: 'Less:',
  lessSr: 'less',
  retained: 'Retained earnings',
  net: 'Net income',
  computed: 'Computed',
  computedTip: 'Computed from the income and expense accounts. No entry posts to it, so it has no register.',
} as const;
