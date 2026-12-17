// Persona 2a: the first person of the couple (couple.ts). Paid every other Friday into their own checking; a student loan and car
// insurance from checking; a phone, subscriptions and everyday personal spending on their card, paid off each month; a monthly sweep
// to savings. Pays the household and a share of the car loan to the other person through the couple's transfers.
import { COUPLE_HISTORY, COUPLE_REFS, COUPLE_TRANSFERS, PERSONA_2A } from './couple-book.ts';
import type { SalariedProfile } from './profile.ts';

const { aChk: CHK, aSav: SAV, aCrd: CRD } = COUPLE_REFS;

export const persona2a: SalariedProfile = {
  id: PERSONA_2A,
  seed: 'persona-2a',
  ...COUPLE_HISTORY,
  accounts: [
    { ref: CHK, name: 'Everyday Checking', numberMask: '5583', kind: 'checking', openingCents: 380_000, txnIds: false },
    { ref: SAV, name: 'Online Savings', numberMask: '1207', kind: 'savings', openingCents: 900_000, txnIds: true },
    { ref: CRD, name: 'Cash Back Mastercard', numberMask: '6641', kind: 'card', openingCents: 0, txnIds: false },
  ],
  salary: { accountRef: CHK, payee: 'NORTHWIND LOGISTICS PAYROLL', providerCategory: 'INCOME_WAGES', memo: 'Direct deposit', cadence: { every: 'biweekly', anchor: '2024-01-12' }, amountCents: 308_462 },
  recurring: [
    { id: 'student-loan', providerCategory: 'LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT', accountRef: CHK, payee: 'Nelnet Student Loan', schedule: { every: 'month', day: 18 }, amountCents: -31_200, jitterDays: 0, amountJitterCents: 0 },
    { id: 'auto-ins', providerCategory: 'TRANSPORTATION_INSURANCE', accountRef: CHK, payee: 'Progressive Insurance', schedule: { every: 'month', day: 24 }, amountCents: -11_240, jitterDays: 0, amountJitterCents: 0 },
    { id: 'phone', providerCategory: 'RENT_AND_UTILITIES_TELEPHONE', accountRef: CRD, payee: 'T-Mobile', schedule: { every: 'month', day: 9 }, amountCents: -6_500, jitterDays: 0, amountJitterCents: 0 },
    { id: 'video', providerCategory: 'ENTERTAINMENT_TV_AND_MOVIES', accountRef: CRD, payee: 'Disney+', schedule: { every: 'month', day: 21 }, amountCents: -1_399, jitterDays: 0, amountJitterCents: 0 },
    { id: 'gym', providerCategory: 'PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS', accountRef: CRD, payee: 'Orangetheory Fitness', schedule: { every: 'month', day: 3 }, amountCents: -15_900, jitterDays: 0, amountJitterCents: 0 },
    { id: 'ira', providerCategory: 'TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS', accountRef: CHK, payee: 'Vanguard IRA Contribution', schedule: { every: 'month', day: 7 }, amountCents: -50_000, jitterDays: 0, amountJitterCents: 0 },
    { id: 'interest', providerCategory: 'INCOME_INTEREST_EARNED', accountRef: SAV, payee: 'Interest Paid', schedule: { every: 'month', day: 31 }, amountCents: 3_100, jitterDays: 0, amountJitterCents: 400 },
  ],
  spend: [
    { id: 'dining', providerCategory: 'FOOD_AND_DRINK_RESTAURANT', accountRef: CRD, payees: ['Sweetgreen', 'Panera Bread', 'Pho Saigon', 'Five Guys', 'Taqueria El Sol'], perDay: 0.3, minCents: 900, maxCents: 5_500 },
    { id: 'coffee', providerCategory: 'FOOD_AND_DRINK_COFFEE', accountRef: CRD, payees: ['Starbucks', "Peet's Coffee"], perDay: 0.25, minCents: 450, maxCents: 950 },
    { id: 'fuel', providerCategory: 'TRANSPORTATION_GAS', accountRef: CRD, payees: ['Shell', 'Arco', 'Costco Gas'], perDay: 0.08, minCents: 3_500, maxCents: 6_000 },
    { id: 'shopping', providerCategory: 'GENERAL_MERCHANDISE_ONLINE_MARKETPLACES', accountRef: CRD, payees: ['Amazon', 'Best Buy', 'Uniqlo'], perDay: 0.15, minCents: 1_500, maxCents: 9_000 },
    { id: 'cash', providerCategory: 'TRANSFER_OUT_WITHDRAWAL', accountRef: CHK, payees: ['ATM Withdrawal'], perDay: 0.05, minCents: 4_000, maxCents: 10_000 },
    { id: 'care', providerCategory: 'PERSONAL_CARE_HAIR_AND_BEAUTY', accountRef: CRD, payees: ['Great Clips', 'Ulta Beauty'], perDay: 0.03, minCents: 2_000, maxCents: 6_500 },
    { id: 'fun', providerCategory: 'ENTERTAINMENT_SPORTING_EVENTS_AMUSEMENT_PARKS_AND_MUSEUMS', accountRef: CRD, payees: ['Regal Cinemas', 'Steam', 'Eventbrite'], perDay: 0.05, minCents: 1_200, maxCents: 8_000 },
  ],
  oneOffs: [
    { id: 'refund-2025', providerCategory: 'INCOME_TAX_REFUND', date: '2025-04-15', accountRef: CHK, payee: 'IRS TREAS 310', memo: 'Tax refund', amountCents: 86_400 },
    { id: 'refund-2026', providerCategory: 'INCOME_TAX_REFUND', date: '2026-04-14', accountRef: CHK, payee: 'IRS TREAS 310', memo: 'Tax refund', amountCents: 91_200 },
    { id: 'bike-2025', providerCategory: 'GENERAL_MERCHANDISE_SPORTING_GOODS', date: '2025-05-17', accountRef: CRD, payee: 'REI', amountCents: -84_900 },
  ],
  transfers: [
    { id: 'to-savings', from: CHK, to: SAV, schedule: { every: 'month', day: 5 }, amountCents: 225_000, payeeOut: 'Transfer to Savings', payeeIn: 'Transfer from Checking' },
  ],
  cardPayment: { from: CHK, card: CRD, day: 26, payeeOut: 'Mastercard Autopay', payeeIn: 'Autopay Payment - Thank You' },
  crossTransfers: COUPLE_TRANSFERS,
};
