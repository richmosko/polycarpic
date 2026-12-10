// The New custodial account dialog's words and rules (DESIGN 5.x, custodial-accounts.html #create and its states). Pure, so it is unit-tested alone.
// Types only from the server packages: this module ships to the browser.

export const ACCOUNT_TYPE_OPTIONS = [
  ['checking', 'Checking'],
  ['savings', 'Savings'],
  ['brokerage', 'Brokerage'],
  ['crypto_wallet', 'Crypto exchange'],
  ['credit_card', 'Credit card'],
  ['tax_authority', 'Tax authority (estimated tax paid)'],
] as const;

export type Field = 'name' | 'institution' | 'accountType' | 'numberLast4';
export type WarnField = 'name' | 'institution';
export type Values = { name: string; institution: string; accountType: string; numberLast4: string };

/** SECURITY R-41, outcome B (warn): 7 or more decimal digits in a row in a free-text field. `\p{Nd}` counts full-width and other script digits too. */
export const hasLongDigitRun = (s: string): boolean => /\p{Nd}{7,}/u.test(s);

const LAST4 = /^[0-9A-Za-z]{4}$/;

export const CREATE_COPY = {
  title: 'New custodial account',
  subtitle: (entity: string) =>
    `An account a bank, brokerage or card issuer holds for ${entity}. It gets a card on this page and its own accounts in the General Ledger, and a connection’s account can import into it.`,
  chartSubtitle: (entity: string) =>
    `An account a bank, brokerage or card issuer holds for ${entity}. It gets a card on Custodial Accounts and its own accounts here, placed by its type, and a connection’s account can import into it.`,
  chartInstitutionHelp: 'The bank, brokerage or card issuer that holds it, for example Bank Y. Custodial Accounts groups accounts by it.',
  intro: 'A custodial account is an account a bank, brokerage or card issuer holds for this entity. Each gets a card here, and a connection’s account imports into it.',
  open: 'New account',
  submit: 'Add account',
  saving: 'Adding…',
  cancel: 'Cancel',
  labels: { name: 'Name', institution: 'Institution', accountType: 'Account type', numberLast4: 'Last 4 of the account number' },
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
  /** R-41 outcome B (DESIGN §5.5 #create-warn): a caution box, not a refusal. `fields` are the ones that hold the run. */
  warnTitle: (fields: readonly WarnField[]): string =>
      fields.length === 2 ? 'The name and institution look like they hold a full account number' : `The ${fields[0] === 'name' ? 'name' : 'institution'} looks like it holds a full account number`,
  warnBody: (fields: readonly WarnField[], entity: string): string =>
      `Every member of ${entity} sees ${fields.length === 2 ? 'them' : `the ${fields[0] === 'name' ? 'name' : 'institution'}`}, so the number would be shown to all of them. Take it out and put only its last 4 in the last field, or save it as it is.`,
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

/** The fields holding a run of 7 or more digits (R-41, warn). */
export const warnFields = (v: Values): WarnField[] => (['name', 'institution'] as const).filter((f) => hasLongDigitRun(v[f]));

export const bodyOf = (v: Values) => ({
  name: v.name.trim(),
  institution: v.institution.trim(),
  accountType: v.accountType,
  ...(v.numberLast4 === '' ? {} : { numberLast4: v.numberLast4 }),
});
