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
export const looksLikeAccountNumber = (s: string): boolean => /\p{Nd}{7,}/u.test(s);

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
  confirmAnyway: 'Save anyway',
  labels: { name: 'Account name', institution: 'Institution', accountType: 'Account type', numberLast4: 'Last 4 of the account number' },
  optional: '(optional)',
  typePlaceholder: 'Choose a type',
  help: {
    name: (entity: string) => `How it’s shown everywhere in Polycarpic, for example Primary Checking. Every member of ${entity} sees it, so leave the account number out and put its last 4 below.`,
    institution: 'The bank, brokerage or card issuer that holds it, for example Bank Y. This page groups accounts by it.',
    accountType: 'Sets where it sits in the General Ledger. A credit card is money owed; a tax authority account holds the estimated tax this entity has paid to the IRS or a state.',
    numberLast4: 'Four letters or digits, as your statements show them. It is shown as ··1234 to tell accounts apart, and a connection’s account ending the same way starts on this one.',
  },
  errors: {
    name: 'Enter a name for the account.',
    institution: 'Enter the bank, brokerage or card issuer that holds it.',
    accountType: 'Choose the account type.',
    numberLast4: 'Enter exactly 4 letters or digits, or leave this empty.',
  },
  number: {
    name: (entity: string) =>
      `Take the account number out of the name. Every member of ${entity} sees this name, so a full account number here would be shown to all of them. Put its last 4 in the field below.`,
    institution: (entity: string) =>
      `Take the account number out of the institution. Every member of ${entity} sees it, so a full account number here would be shown to all of them. Put its last 4 in the field below.`,
  },
  refused: { title: (entity: string) => `You can’t add accounts to ${entity} now`, body: 'Your role on this entity may have changed, or you are no longer a member. Nothing was saved. Close this; the page shows what you can do now.' },
  failed: { title: 'Couldn’t add the account', body: 'Nothing was saved. Try again.' },
  added: (name: string) => `${name} added. A connection’s account can now import into it.`,
  openConnections: 'Open Connections',
} as const;

/** Name and institution are trimmed before the check; an empty last 4 is left out of the body. */
export function check(v: Values): Partial<Record<Field, string>> {
  const e: Partial<Record<Field, string>> = {};
  if (v.name.trim() === '') e.name = CREATE_COPY.errors.name;
  if (v.institution.trim() === '') e.institution = CREATE_COPY.errors.institution;
  if (!ACCOUNT_TYPE_OPTIONS.some(([k]) => k === v.accountType)) e.accountType = CREATE_COPY.errors.accountType;
  if (v.numberLast4 !== '' && !LAST4.test(v.numberLast4)) e.numberLast4 = CREATE_COPY.errors.numberLast4;
  return e;
}

/** The R-41 warnings the values draw, by field. */
export function numberWarnings(v: Values, entity: string): Partial<Record<'name' | 'institution', string>> {
  const w: Partial<Record<'name' | 'institution', string>> = {};
  if (looksLikeAccountNumber(v.name)) w.name = CREATE_COPY.number.name(entity);
  if (looksLikeAccountNumber(v.institution)) w.institution = CREATE_COPY.number.institution(entity);
  return w;
}

export const bodyOf = (v: Values) => ({
  name: v.name.trim(),
  institution: v.institution.trim(),
  accountType: v.accountType,
  ...(v.numberLast4 === '' ? {} : { numberLast4: v.numberLast4 }),
});
