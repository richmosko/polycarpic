// The New custodial account dialog's words and rules (DESIGN 5.x, custodial-accounts.html #create and its states). Pure, so it is unit-tested alone.
// Types only from the server packages: this module ships to the browser.

export const ACCOUNT_TYPE_OPTIONS = [
  ['checking', 'Checking'],
  ['savings', 'Savings'],
  ['brokerage', 'Brokerage'],
  ['crypto_wallet', 'Crypto wallet'],
  ['credit_card', 'Credit card'],
  ['tax_authority', 'Tax authority (estimated tax paid)'],
] as const;

export type Field = 'name' | 'institution' | 'accountType' | 'numberLast4';
export type Values = { name: string; institution: string; accountType: string; numberLast4: string };

/** SECURITY R-41, outcome B (warn): 7 or more decimal digits in a row in a free-text field. `\p{Nd}` counts full-width and other script digits too. */
export const hasLongDigitRun = (s: string): boolean => /\p{Nd}{7,}/u.test(s);

const LAST4 = /^[0-9A-Za-z]{4}$/;

export const CREATE_COPY = {
  title: 'New custodial account',
  subtitle: (entity: string) =>
    `An account a bank, brokerage or card issuer holds for ${entity}. It gets a card on this page and its own accounts in the General Ledger, and a connection’s account can import into it.`,
  intro: 'A custodial account is an account a bank, brokerage or card issuer holds for this entity. Each gets a card here, and a connection’s account imports into it.',
  open: 'New account',
  submit: 'Add account',
  saving: 'Adding…',
  cancel: 'Cancel',
  labels: { name: 'Account name', institution: 'Institution', accountType: 'Account type', numberLast4: 'Last 4 of the account number' },
  optional: '(optional)',
  typePlaceholder: 'Choose a type',
  help: {
    name: (entity: string) => `How it’s shown everywhere in Polycarpic, for example Primary Checking. Every member of ${entity} sees it, so leave the account number out and put its last 4 below.`,
    institution: 'The bank, brokerage or card issuer that holds it, for example Bank Y. This page groups accounts by it.',
    accountType: 'Sets where it sits in the General Ledger. A credit card is money owed; a tax authority account holds the estimated tax this entity has paid to the IRS or a state.',
    numberLast4: 'Four letters or digits, as your statements show them. It is shown as ··1234 to tell accounts apart, and a connection’s account ending the same way starts on this one.',
  },
  nameEmpty: 'Enter a name for the account.',
  institutionEmpty: 'Enter the bank, brokerage or card issuer that holds it.',
  typeEmpty: 'Choose the account type.',
  last4Bad: 'Enter exactly 4 letters or digits, or leave this empty.',
  saveAnyway: 'Save anyway',
  /** R-41 outcome B: a warning, not a refusal. It says what was seen, who sees the field, and where the last 4 goes. */
  numberWarn: (field: 'name' | 'institution'): string =>
    field === 'name'
      ? 'This looks like a full account number. Every member of this entity sees the name, so a full account number here would be shown to all of them. Put its last 4 in the field below, or choose Save anyway.'
      : 'This looks like a full account number. Every member of this entity sees the institution, so a full account number here would be shown to all of them. Put its last 4 in the field below, or choose Save anyway.',
  notFoundTitle: (entity: string): string => `You can’t add accounts to ${entity} now`,
  notFound: 'Your role on this entity may have changed, or you are no longer a member. Nothing was saved. Close this; the page shows what you can do now.',
  failedTitle: 'Couldn’t add the account',
  failed: 'Nothing was saved. Try again.',
  tooLong: 'Use 80 characters or fewer.',
  added: (name: string) => `${name} added. A connection’s account can now import into it.`,
  openConnections: 'Open Connections',
} as const;

/** Name and institution are trimmed before the check; an empty last 4 is left out of the body. */
export function validateCreate(v: Values): Partial<Record<Field, string>> | null {
  const e: Partial<Record<Field, string>> = {};
  if (v.name.trim() === '') e.name = CREATE_COPY.nameEmpty;
  else if (v.name.trim().length > 80) e.name = CREATE_COPY.tooLong;
  if (v.institution.trim() === '') e.institution = CREATE_COPY.institutionEmpty;
  else if (v.institution.trim().length > 80) e.institution = CREATE_COPY.tooLong;
  if (!ACCOUNT_TYPE_OPTIONS.some(([k]) => k === v.accountType)) e.accountType = CREATE_COPY.typeEmpty;
  if (v.numberLast4 !== '' && !LAST4.test(v.numberLast4)) e.numberLast4 = CREATE_COPY.last4Bad;
  return Object.keys(e).length ? e : null;
}

/** The R-41 warnings the values draw, by field. */
export function numberWarnings(v: Values): Partial<Record<'name' | 'institution', string>> {
  const w: Partial<Record<'name' | 'institution', string>> = {};
  if (hasLongDigitRun(v.name)) w.name = CREATE_COPY.numberWarn('name');
  if (hasLongDigitRun(v.institution)) w.institution = CREATE_COPY.numberWarn('institution');
  return w;
}

export const bodyOf = (v: Values) => ({
  name: v.name.trim(),
  institution: v.institution.trim(),
  accountType: v.accountType,
  ...(v.numberLast4 === '' ? {} : { numberLast4: v.numberLast4 }),
});
