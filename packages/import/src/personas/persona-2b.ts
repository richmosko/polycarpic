// Persona 2b: the second person of the couple (couple.ts). Paid on the 15th and the last day of the month into their own checking,
// which carries provider transaction ids; the car loan from checking; a phone, subscriptions and personal spending on their card,
// paid off each month; a monthly sweep to savings. Pays the household and grocery top-ups, and receives a car-loan share.
import { COUPLE_HISTORY, COUPLE_REFS, COUPLE_TRANSFERS, PERSONA_2B } from './couple-book.ts';
import type { SalariedProfile } from './profile.ts';

const { bChk: CHK, bSav: SAV, bCrd: CRD } = COUPLE_REFS;

export const persona2b: SalariedProfile = {
  id: PERSONA_2B,
  seed: 'persona-2b',
  ...COUPLE_HISTORY,
  accounts: [
    { ref: CHK, name: 'Free Checking', numberMask: '2290', kind: 'checking', openingCents: 450_000, txnIds: true },
    { ref: SAV, name: 'Savings', numberMask: '7034', kind: 'savings', openingCents: 650_000, txnIds: false },
    { ref: CRD, name: 'Travel Rewards Visa', numberMask: '9158', kind: 'card', openingCents: 0, txnIds: false },
  ],
  salary: { accountRef: CHK, payee: 'CEDAR VALLEY HEALTH PAYROLL', providerCategory: 'INCOME_WAGES', memo: 'Payroll', cadence: { every: 'semimonthly', days: [15, 31] }, amountCents: 246_150 },
  recurring: [
    { id: 'car-loan', providerCategory: 'LOAN_PAYMENTS_CAR_PAYMENT', accountRef: CHK, payee: 'Honda Financial Services', schedule: { every: 'month', day: 20 }, amountCents: -43_000, jitterDays: 0, amountJitterCents: 0 },
    { id: 'phone', providerCategory: 'RENT_AND_UTILITIES_TELEPHONE', accountRef: CRD, payee: 'AT&T Wireless', schedule: { every: 'month', day: 14 }, amountCents: -5_800, jitterDays: 0, amountJitterCents: 0 },
    { id: 'video', providerCategory: 'ENTERTAINMENT_TV_AND_MOVIES', accountRef: CRD, payee: 'Hulu', schedule: { every: 'month', day: 11 }, amountCents: -1_799, jitterDays: 0, amountJitterCents: 0 },
    { id: 'books', providerCategory: 'ENTERTAINMENT_MUSIC_AND_AUDIO', accountRef: CRD, payee: 'Audible', schedule: { every: 'month', day: 26 }, amountCents: -1_495, jitterDays: 0, amountJitterCents: 0 },
    { id: 'ira', providerCategory: 'TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS', accountRef: CHK, payee: 'Fidelity IRA Contribution', schedule: { every: 'month', day: 16 }, amountCents: -25_000, jitterDays: 0, amountJitterCents: 0 },
    { id: 'interest', providerCategory: 'INCOME_INTEREST_EARNED', accountRef: SAV, payee: 'Interest Paid', schedule: { every: 'month', day: 31 }, amountCents: 2_200, jitterDays: 0, amountJitterCents: 300 },
  ],
  spend: [
    { id: 'dining', providerCategory: 'FOOD_AND_DRINK_RESTAURANT', accountRef: CRD, payees: ['Chipotle', 'Noodles & Company', 'Olive Garden', 'Corner Bakery'], perDay: 0.22, minCents: 900, maxCents: 4_800 },
    { id: 'coffee', providerCategory: 'FOOD_AND_DRINK_COFFEE', accountRef: CRD, payees: ['Dutch Bros Coffee', 'Starbucks'], perDay: 0.2, minCents: 400, maxCents: 900 },
    { id: 'shopping', providerCategory: 'GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES', accountRef: CRD, payees: ['Old Navy', 'Nordstrom Rack', 'Amazon', 'Etsy'], perDay: 0.14, minCents: 1_500, maxCents: 8_500 },
    { id: 'transit', providerCategory: 'TRANSPORTATION_TAXIS_AND_RIDE_SHARES', accountRef: CRD, payees: ['Uber', 'Lyft'], perDay: 0.06, minCents: 900, maxCents: 3_800 },
    { id: 'health', providerCategory: 'MEDICAL_PHARMACIES_AND_SUPPLEMENTS', accountRef: CRD, payees: ['Walgreens', 'Rite Aid'], perDay: 0.04, minCents: 700, maxCents: 4_200 },
    { id: 'books-shop', providerCategory: 'GENERAL_MERCHANDISE_BOOKSTORES_AND_NEWSSTANDS', accountRef: CRD, payees: ['Barnes & Noble', "Powell's Books"], perDay: 0.03, minCents: 1_200, maxCents: 4_500 },
  ],
  oneOffs: [
    { id: 'refund-2025', providerCategory: 'INCOME_TAX_REFUND', date: '2025-03-28', accountRef: CHK, payee: 'IRS TREAS 310', memo: 'Tax refund', amountCents: 64_300 },
    { id: 'refund-2026', providerCategory: 'INCOME_TAX_REFUND', date: '2026-03-27', accountRef: CHK, payee: 'IRS TREAS 310', memo: 'Tax refund', amountCents: 71_800 },
    { id: 'flight-2026', providerCategory: 'TRAVEL_FLIGHTS', date: '2026-06-08', accountRef: CRD, payee: 'Alaska Airlines', amountCents: -61_200 },
  ],
  transfers: [
    { id: 'to-savings', from: CHK, to: SAV, schedule: { every: 'month', day: 2 }, amountCents: 110_000, payeeOut: 'Transfer to Savings', payeeIn: 'Transfer from Checking' },
  ],
  cardPayment: { from: CHK, card: CRD, day: 23, payeeOut: 'Visa Payment', payeeIn: 'Payment Received - Thank You' },
  crossTransfers: COUPLE_TRANSFERS,
};
