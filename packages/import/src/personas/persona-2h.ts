// Persona 2h: the couple's household (couple.ts). No pay and no card of its own: both people pay into the joint checking account,
// which carries the rent, the utilities, groceries and shared spending on its debit card, and sweeps a little to joint savings.
import { COUPLE_HISTORY, COUPLE_REFS, COUPLE_TRANSFERS, PERSONA_2H } from './couple-book.ts';
import type { PersonaProfile } from './profile.ts';

const { hChk: CHK, hSav: SAV } = COUPLE_REFS;

export const persona2h: PersonaProfile = {
  id: PERSONA_2H,
  seed: 'persona-2h',
  ...COUPLE_HISTORY,
  accounts: [
    { ref: CHK, name: 'Joint Checking', numberMask: '3361', kind: 'checking', openingCents: 900_000, txnIds: false },
    { ref: SAV, name: 'Joint Emergency Savings', numberMask: '4475', kind: 'savings', openingCents: 1_200_000, txnIds: true },
  ],
  recurring: [
    { id: 'rent', providerCategory: 'RENT_AND_UTILITIES_RENT', accountRef: CHK, payee: 'Lakeside Commons Apartments', memo: 'Rent', schedule: { every: 'month', day: 1 }, amountCents: -265_000, jitterDays: 0, amountJitterCents: 0 },
    { id: 'electric', providerCategory: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY', accountRef: CHK, payee: 'City Light & Power', schedule: { every: 'month', day: 14 }, amountCents: -11_500, jitterDays: 2, amountJitterCents: 3_500 },
    { id: 'gas', providerCategory: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY', accountRef: CHK, payee: 'Northwest Natural Gas', schedule: { every: 'month', day: 16 }, amountCents: -6_000, jitterDays: 2, amountJitterCents: 3_000 },
    { id: 'internet', providerCategory: 'RENT_AND_UTILITIES_INTERNET_AND_CABLE', accountRef: CHK, payee: 'Spectrum Internet', schedule: { every: 'month', day: 22 }, amountCents: -7_499, jitterDays: 0, amountJitterCents: 0 },
    { id: 'water', providerCategory: 'RENT_AND_UTILITIES_WATER', accountRef: CHK, payee: 'City Water & Sewer', schedule: { every: 'month', day: 27 }, amountCents: -6_800, jitterDays: 1, amountJitterCents: 1_200 },
    { id: 'renters-ins', providerCategory: 'GENERAL_SERVICES_INSURANCE', accountRef: CHK, payee: 'Lemonade Insurance', schedule: { every: 'month', day: 6 }, amountCents: -2_100, jitterDays: 0, amountJitterCents: 0 },
    { id: 'video', providerCategory: 'ENTERTAINMENT_TV_AND_MOVIES', accountRef: CHK, payee: 'Netflix', schedule: { every: 'month', day: 10 }, amountCents: -1_549, jitterDays: 0, amountJitterCents: 0 },
    { id: 'interest', providerCategory: 'INCOME_INTEREST_EARNED', accountRef: SAV, payee: 'Interest Paid', schedule: { every: 'month', day: 31 }, amountCents: 4_100, jitterDays: 0, amountJitterCents: 500 },
  ],
  spend: [
    { id: 'groceries', providerCategory: 'FOOD_AND_DRINK_GROCERIES', accountRef: CHK, payees: ['Safeway', "Trader Joe's", 'Fred Meyer', 'Costco'], perDay: 0.4, minCents: 2_500, maxCents: 16_000 },
    { id: 'household', providerCategory: 'GENERAL_MERCHANDISE_SUPERSTORES', accountRef: CHK, payees: ['Target', 'Home Depot', 'IKEA'], perDay: 0.1, minCents: 2_000, maxCents: 15_000 },
    { id: 'pet', providerCategory: 'GENERAL_MERCHANDISE_PET_SUPPLIES', accountRef: CHK, payees: ['Chewy', 'Petco'], perDay: 0.04, minCents: 3_000, maxCents: 8_000 },
    { id: 'dining-out', providerCategory: 'FOOD_AND_DRINK_RESTAURANT', accountRef: CHK, payees: ['Olive & Vine Bistro', 'Kura Sushi', 'Red Robin'], perDay: 0.1, minCents: 3_000, maxCents: 12_000 },
  ],
  oneOffs: [
    { id: 'sofa-2025', providerCategory: 'HOME_IMPROVEMENT_FURNITURE', date: '2025-09-20', accountRef: CHK, payee: 'West Elm', amountCents: -139_900 },
    { id: 'deposit-refund-2026', providerCategory: 'TRANSFER_IN_DEPOSIT', date: '2026-02-11', accountRef: CHK, payee: 'Utility Deposit Refund', amountCents: 15_000 },
  ],
  transfers: [
    { id: 'to-savings', from: CHK, to: SAV, schedule: { every: 'month', day: 8 }, amountCents: 30_000, payeeOut: 'Transfer to Joint Savings', payeeIn: 'Transfer from Joint Checking' },
  ],
  crossTransfers: COUPLE_TRANSFERS,
};
