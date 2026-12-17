// Persona 1: a single person with checking, savings, a credit card and a brokerage account. Salary every other Friday, rent and
// utilities from checking, subscriptions and everyday spending on the card, and the card paid off each month from checking.
// The brokerage account reports cash movements and a balance only; holdings and trades come with POLY-203.
import type { SalariedProfile } from './profile.ts';

const CHK = 'p1-chk';
const SAV = 'p1-sav';
const CRD = 'p1-crd';
const BRK = 'p1-brk';

export const persona1: SalariedProfile = {
  id: 'fake-persona-1',
  seed: 'persona-1',
  historyFrom: '2020-01-01',
  historyTo: '2029-12-31',
  balanceAsOf: '2026-01-01',
  accounts: [
    { ref: CHK, name: 'Everyday Checking', numberMask: '4417', kind: 'checking', openingCents: 420_000, txnIds: false },
    { ref: SAV, name: 'High-Yield Savings', numberMask: '8820', kind: 'savings', openingCents: 1_500_000, txnIds: true },
    { ref: CRD, name: 'Rewards Visa', numberMask: '3096', kind: 'card', openingCents: 0, txnIds: false },
    { ref: BRK, name: 'Brokerage Cash', numberMask: '7712', kind: 'brokerage', openingCents: 2_500_000, txnIds: true },
  ],
  salary: { accountRef: CHK, payee: 'ACME ROBOTICS PAYROLL', providerCategory: 'INCOME_WAGES', memo: 'Direct deposit', cadence: { every: 'biweekly', anchor: '2024-01-05' }, amountCents: 284_615 },
  recurring: [
    { id: 'rent', providerCategory: 'RENT_AND_UTILITIES_RENT', accountRef: CHK, payee: 'Maple Court Apartments', memo: 'Rent', schedule: { every: 'month', day: 1 }, amountCents: -185_000, jitterDays: 0, amountJitterCents: 0 },
    { id: 'electric', providerCategory: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY', accountRef: CHK, payee: 'Pacific Power & Light', schedule: { every: 'month', day: 12 }, amountCents: -9_200, jitterDays: 2, amountJitterCents: 2_800 },
    { id: 'internet', providerCategory: 'RENT_AND_UTILITIES_INTERNET_AND_CABLE', accountRef: CHK, payee: 'Comcast Xfinity', schedule: { every: 'month', day: 20 }, amountCents: -7_999, jitterDays: 0, amountJitterCents: 0 },
    { id: 'auto-ins', providerCategory: 'TRANSPORTATION_INSURANCE', accountRef: CHK, payee: 'Geico Insurance', schedule: { every: 'month', day: 25 }, amountCents: -12_840, jitterDays: 0, amountJitterCents: 0 },
    { id: 'phone', providerCategory: 'RENT_AND_UTILITIES_TELEPHONE', accountRef: CRD, payee: 'Verizon Wireless', schedule: { every: 'month', day: 8 }, amountCents: -8_500, jitterDays: 0, amountJitterCents: 0 },
    { id: 'video', providerCategory: 'ENTERTAINMENT_TV_AND_MOVIES', accountRef: CRD, payee: 'Netflix', schedule: { every: 'month', day: 5 }, amountCents: -1_549, jitterDays: 0, amountJitterCents: 0 },
    { id: 'music', providerCategory: 'ENTERTAINMENT_MUSIC_AND_AUDIO', accountRef: CRD, payee: 'Spotify', schedule: { every: 'month', day: 17 }, amountCents: -1_199, jitterDays: 0, amountJitterCents: 0 },
    { id: 'gym', providerCategory: 'PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS', accountRef: CRD, payee: 'Planet Fitness', schedule: { every: 'month', day: 1 }, amountCents: -2_499, jitterDays: 0, amountJitterCents: 0 },
    { id: 'interest', providerCategory: 'INCOME_INTEREST_EARNED', accountRef: SAV, payee: 'Interest Paid', schedule: { every: 'month', day: 31 }, amountCents: 5_400, jitterDays: 0, amountJitterCents: 600 },
    { id: 'dividend', providerCategory: 'INCOME_DIVIDENDS', accountRef: BRK, payee: 'Dividend Payment', schedule: { every: 'month', day: 28 }, amountCents: 3_200, jitterDays: 0, amountJitterCents: 900 },
  ],
  spend: [
    { id: 'groceries', providerCategory: 'FOOD_AND_DRINK_GROCERIES', accountRef: CRD, payees: ["Trader Joe's", 'Safeway', 'Whole Foods Market'], perDay: 0.3, minCents: 2_500, maxCents: 14_000 },
    { id: 'dining', providerCategory: 'FOOD_AND_DRINK_RESTAURANT', accountRef: CRD, payees: ['Chipotle', 'Blue Bottle Coffee', 'Thai Basil Kitchen', 'Sushi Ota', 'Local Pizza Co'], perDay: 0.35, minCents: 800, maxCents: 6_500 },
    { id: 'fuel', providerCategory: 'TRANSPORTATION_GAS', accountRef: CRD, payees: ['Shell', 'Chevron'], perDay: 0.1, minCents: 3_500, maxCents: 6_200 },
    { id: 'transit', providerCategory: 'TRANSPORTATION_TAXIS_AND_RIDE_SHARES', accountRef: CRD, payees: ['Uber', 'Lyft', 'Metro Transit'], perDay: 0.12, minCents: 450, maxCents: 3_200 },
    { id: 'shopping', providerCategory: 'GENERAL_MERCHANDISE_ONLINE_MARKETPLACES', accountRef: CRD, payees: ['Amazon', 'Target', 'REI'], perDay: 0.2, minCents: 1_200, maxCents: 12_000 },
    { id: 'health', providerCategory: 'MEDICAL_PHARMACIES_AND_SUPPLEMENTS', accountRef: CRD, payees: ['CVS Pharmacy', 'Walgreens'], perDay: 0.04, minCents: 600, maxCents: 4_500 },
    { id: 'fun', providerCategory: 'ENTERTAINMENT_SPORTING_EVENTS_AMUSEMENT_PARKS_AND_MUSEUMS', accountRef: CRD, payees: ['AMC Theatres', 'Steam', 'Ticketmaster'], perDay: 0.05, minCents: 1_000, maxCents: 9_000 },
  ],
  oneOffs: [
    { id: 'refund-2024', providerCategory: 'INCOME_TAX_REFUND', date: '2024-04-12', accountRef: CHK, payee: 'IRS TREAS 310', memo: 'Tax refund', amountCents: 134_200 },
    { id: 'refund-2025', providerCategory: 'INCOME_TAX_REFUND', date: '2025-04-10', accountRef: CHK, payee: 'IRS TREAS 310', memo: 'Tax refund', amountCents: 118_700 },
    { id: 'refund-2026', providerCategory: 'INCOME_TAX_REFUND', date: '2026-04-09', accountRef: CHK, payee: 'IRS TREAS 310', memo: 'Tax refund', amountCents: 126_500 },
    { id: 'flight-2024', providerCategory: 'TRAVEL_FLIGHTS', date: '2024-11-18', accountRef: CRD, payee: 'Delta Air Lines', amountCents: -42_800 },
    { id: 'flight-2025', providerCategory: 'TRAVEL_FLIGHTS', date: '2025-11-17', accountRef: CRD, payee: 'Delta Air Lines', amountCents: -46_300 },
    { id: 'laptop-2025', date: '2025-06-03', accountRef: CRD, payee: 'Apple Store', amountCents: -129_900 },
  ],
  transfers: [
    { id: 'to-savings', from: CHK, to: SAV, schedule: { every: 'month', day: 3 }, amountCents: 90_000, payeeOut: 'Transfer to Savings', payeeIn: 'Transfer from Checking' },
    { id: 'to-brokerage', from: CHK, to: BRK, schedule: { every: 'month', day: 4 }, amountCents: 60_000, payeeOut: 'Transfer to Brokerage', payeeIn: 'Deposit from Checking' },
  ],
  cardPayment: { from: CHK, card: CRD, day: 22, payeeOut: 'Visa Payment', payeeIn: 'Payment Thank You' },
};
